import { makeAutoObservable, observable, reaction } from 'mobx';
import { Cloud, HardDrive } from 'lucide-react';
import { ChatBoxStore } from '@react-doc-package/ai-utils/comp-mdx/chat/ChatBoxStore.js';
import { AgentConfirmStore } from '@react-doc-package/ai-utils/comp-mdx/confirm/AgentConfirmStore.js';
import { ConversationListStore } from '@react-doc-package/ai-utils/comp-mdx/conversation/ConversationListStore.js';
import { conversationKeeperBrowserCreate } from '@react-doc-package/ai-utils/comp-mdx/conversation/conversation-keeper-browser.js';
import { conversationKeeperJoin } from '@react-doc-package/ai-utils/comp-mdx/conversation/conversation-keeper-join.js';
import { claudeDirectHarness } from '@react-doc-package/ai-utils/comp-mdx/direct/claude-direct-harness.js';
import { AssistantPlaceStore } from '@react-doc-package/ai-utils/comp-mdx/place/AssistantPlaceStore.js';
import { AgentServiceStore } from '@react-doc-package/ai-utils/comp-mdx/service/AgentServiceStore.js';
import { EXTRACT_CONFIRM_KIND_LIST, EXTRACT_CONFIRM_MODE, EXTRACT_RESUME_HINT, EXTRACT_SYSTEM_TEXT, extractContextTextGet, extractToolListBuild } from './extract-tool.js';

// The assistant of the workbench, as its page keeps it (../../doc/README.md#the-assistant): what
// asks the model, where its panel stands, what the person is asked about first, the conversations,
// and what is being written in its box. Made once by the portal, with the workbench handed in as
// the host of the tools (extract-tool.js); everything of a model, a key, a chat and a panel is
// react-doc's package ai-utils, as the assistants of the other apps are built.
//
//   new ExtractAssistantStore({ host, serviceStore?, storageKey? })
//     host           the workbench (WorkbenchStore), as the tools need it
//     serviceStore   the service layer of the page: where it declares the conversation service, a
//                    model is asked through it for the account
//     storageKey     what the choices of the person are kept under in the browser
//
// A CONVERSATION IS KEPT IN ONE OF TWO PLACES, and where it is kept and how its model is asked go
// together (the same as the other apps; ai-utils: conversationKeeperJoin):
//   browser   kept in this browser, and asked FROM THE PAGE ITSELF with a key of the person's own
//             (bring your own key; claudeDirectHarness of ai-utils). What is said, and what the
//             assistant reads of a page, goes to the provider of the model and nowhere else
//   account   kept at the conversation service, for the account, and asked THROUGH THE SERVICE
//             with a key the account may use there: there again on every device
// The account is a place where the page declares the conversation service and it answers for the
// person; the browser always is one. A new conversation is the account's where there is one.

const STEP_MAX = 60;
const TEMPLATE_CONVERSATION = 'conversation';
// what the conversation service files the conversations of this app under
export const EXTRACT_APP = 'tab-utils-extract';
const PLACE_BROWSER_ID = 'browser';
const PLACE_ACCOUNT_ID = 'account';
const AGENT_STATUS_READY = 'ready';
// the agent of a place is being reached (not asked yet, or on its way)
const AGENT_STATUS_PENDING_LIST = ['idle', 'connecting'];
const CONFIRM_LABEL_BY_KIND = { delete: 'Removing a recipe', write: 'Saving, proving and keeping' };

const PLACE_BROWSER = {
	id: PLACE_BROWSER_ID, label: 'This browser', says: 'Kept in this browser alone, and asked from this page with a key of your own.',
	moveLabel: 'Move to this browser', moveSays: 'It is then kept in this browser alone, and asked with a key of your own.', icon: HardDrive,
};
const PLACE_ACCOUNT = {
	id: PLACE_ACCOUNT_ID, label: 'Your account', says: 'Kept for your account, and asked through the service of this site: there again on every device.',
	moveLabel: 'Move to your account', moveSays: 'It is then kept for your account, and asked through the service of this site.', icon: Cloud,
};

export class ExtractAssistantStore {
	disposeList = [];

	constructor({ host, serviceStore, storageKey = 'tab-utils-extract.assistant' } = {}) {
		this.host = host;
		this.storageKey = storageKey;
		this.serviceStore = serviceStore;
		// the page declares the conversation service: an account is asked through it
		this.isServed = Boolean(serviceStore?.requireGet?.(TEMPLATE_CONVERSATION));
		// the agent that asks from the page itself, with a key of the person's own. on a page with the
		// service it keeps its model and its key apart from those of the service
		this.agentDirect = new AgentServiceStore({ harnessCreate: claudeDirectHarness.create, storageKey: this.isServed ? `${storageKey}.direct` : storageKey });
		this.agentService = this.isServed ? new AgentServiceStore({ serviceStore, templateName: TEMPLATE_CONVERSATION, docPage: EXTRACT_APP, storageKey }) : null;
		this.keeperBrowser = conversationKeeperBrowserCreate({ name: storageKey });
		this.keeperShown = { key: null, keeper: null };
		this.place = new AssistantPlaceStore({ storageKey: `${storageKey}.place` });
		this.confirm = new AgentConfirmStore({
			storageKey: `${storageKey}.confirm`,
			kindList: EXTRACT_CONFIRM_KIND_LIST.map((kind) => ({ id: kind, label: CONFIRM_LABEL_BY_KIND[kind], isEnforced: EXTRACT_CONFIRM_MODE[kind] === 'enforced', isAsked: EXTRACT_CONFIRM_MODE[kind] !== 'free' })),
		});
		this.box = new ChatBoxStore();
		// the tools name the model that wrote a recipe: the one of the conversation open
		host.assistantModelGet = () => this.agent?.model ?? '';
		this.toolList = extractToolListBuild({ host, confirm: this.confirm });
		this.conversations = new ConversationListStore({ keeperGet: this.keeperGet, sessionMake: this.sessionMake, storageKey: `${storageKey}.conversation` });
		makeAutoObservable(this, {
			host: false, storageKey: false, serviceStore: false, isServed: false, agentDirect: false, agentService: observable.ref,
			keeperHold: false, keeperBrowser: false, keeperShown: false, conversations: false,
			place: false, confirm: false, box: false, toolList: false, disposeList: false, keeperGet: false, sessionMake: false,
		}, { autoBind: true });
		this.disposeList = [
			// a tool that waits for the person is seen: the panel is shown
			reaction(() => Boolean(this.session?.confirmPending), (isPending) => { if (isPending) this.place.open(); }),
			// the agents of the places there are reached once the panel is shown, and again when a place arrives
			reaction(() => [this.place.isOpen, this.isAccountOffered].join('|'), () => this.connect(), { fireImmediately: true }),
		];
	}

	// the account: where the page has the conversation service and it answers for the person
	get isAccountOffered() {
		if (!this.isServed) return false;
		const status = this.serviceStore?.requireGet?.(TEMPLATE_CONVERSATION)?.state?.status ?? '';
		return status === 'met' || status === 'noInstance';
	}

	// the place of the conversation open (where a new one is made, while none is open yet)
	get placeOpen() {
		return this.conversations.currentPlace || (this.isAccountOffered ? PLACE_ACCOUNT_ID : PLACE_BROWSER_ID);
	}

	get isAccountPlace() {
		return this.placeOpen === PLACE_ACCOUNT_ID;
	}

	// the agent of the conversation open: what asks its model, with its models and its key
	get agent() {
		return this.isAccountPlace && this.agentService ? this.agentService : this.agentDirect;
	}

	connect() {
		if (!this.place.isOpen) return;
		void this.agentDirect.connect();
		if (this.isAccountOffered) void this.agentService?.connect();
	}

	dispose() {
		for (const dispose of this.disposeList) dispose();
		this.conversations.dispose();
		this.session?.stop();
	}

	// the conversation open: a session of the harness on its log (null until a model can be asked)
	get session() {
		return this.conversations.session;
	}

	// where the conversations are kept, once the agents of the places are reached: the places there
	// are, as one keeper. the same keeper is answered as the same thing while nothing of it changed
	keeperGet = () => {
		const direct = this.agentDirect;
		const service = this.isAccountOffered ? this.agentService : null;
		// nothing is listed while a place is still being reached: the list is read once, whole
		if ([direct, service].some((agent) => agent && AGENT_STATUS_PENDING_LIST.includes(agent.status))) return this.keeperHold(null, null);
		const keeperOfBrowser = direct.status === AGENT_STATUS_READY ? this.keeperBrowser : null;
		const keeperOfAccount = service?.status === AGENT_STATUS_READY ? service.conversationKeeper : null;
		// a service that was not reached: said as a place that lists nothing, beside what the browser keeps
		const accountMessage = service && !keeperOfAccount ? service.message || 'the service was not reached' : '';
		if (!keeperOfBrowser && !keeperOfAccount) return this.keeperHold(null, null);
		const isMoveOffered = Boolean(keeperOfBrowser && keeperOfAccount);
		const key = [keeperOfBrowser, keeperOfAccount, isMoveOffered, accountMessage];
		return this.keeperHold(key, () => conversationKeeperJoin({
			partList: [
				...(keeperOfBrowser ? [{ place: PLACE_BROWSER, keeper: keeperOfBrowser }] : []),
				...(keeperOfAccount ? [{ place: PLACE_ACCOUNT, keeper: keeperOfAccount }] : []),
				...(service && !keeperOfAccount && keeperOfBrowser ? [{ place: PLACE_ACCOUNT, keeper: null, message: accountMessage }] : []),
			],
			// a new conversation is the account's where there is one to write to
			placeNewGet: () => (keeperOfAccount ? PLACE_ACCOUNT_ID : PLACE_BROWSER_ID),
			isMoveOffered,
		}));
	};

	// the keeper made for a set of places, kept while the set is the same
	keeperHold(key, make) {
		const held = this.keeperShown;
		const isSame = key === null ? held.key === null : Array.isArray(held.key) && key.every((one, index) => one === held.key[index]);
		if (!isSame) this.keeperShown = { key, keeper: key === null ? null : make() };
		return this.keeperShown.keeper;
	}

	// a session of a conversation, as the keeper of the conversations asks for one (option: its log,
	// and its place: the agent of that place asks its model)
	sessionMake = ({ place, ...option } = {}) => (place === PLACE_ACCOUNT_ID && this.agentService ? this.agentService : this.agentDirect).sessionCreate({
		systemText: EXTRACT_SYSTEM_TEXT,
		toolList: this.toolList,
		contextTextGet: () => extractContextTextGet({ host: this.host, confirm: this.confirm }),
		resumeHint: EXTRACT_RESUME_HINT,
		stepMax: STEP_MAX,
		...option,
	});

	conversationNew() {
		this.conversations.startNew();
	}
}
