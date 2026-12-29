import { useEffect, useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { AuthSessionLine, PortalSwitcher, useDocStores } from '@wwf971/react-doc';
import { Button, CircularProgress, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ExtractAssistant, ExtractAssistantToggle } from '../assistant/ExtractAssistant.jsx';
import { ExtractAssistantStore } from '../assistant/ExtractAssistantStore.js';
import { extensionHostBuild, extensionHostIs } from '../host/extension-host.js';
import { TEMPLATE_NAME, extractApiBuild, transportAccountBuild } from '../workbench/extract-api.js';
import { PLACE_TAB, placeRead } from '../workbench/extract-format.js';
import { Workbench, WorkbenchAccess } from '../workbench/Workbench.jsx';
import { WorkbenchStore } from '../workbench/WorkbenchStore.js';

// The portal Page Extract (../../doc/README.md#the-workbench): what an account keeps of page
// extraction at the tab cloud, in the whole window. What it draws is Workbench; here: who is asked,
// whether the account is served, the portal's Edit (one edit mode: the portal's,
// config.portal.isEditing; nothing changes while it is off), and the assistant, made once with the
// workbench as the host of its tools.
//
// THE SAME PORTAL HAS TWO HOSTS, told apart by where the page runs:
//   a doc page       (the product, the package's own page) the one cloud of the account signed in,
//                    through the service layer of the page; the assistant asks a model through
//                    the conversation service where the page declares it
//   the extension    (a page of Tab Utils, ../host/extension-host.js) the cloud asked through the
//                    extension, with the sign-in of its popup; a tab of the browser is captured
//                    here and now; the assistant asks a model from the page, with a key of the
//                    person's own
//
// The stores live as long as the page; the place shown is the place of the portal, so Back and
// Forward walk it and an address names it.

// the least width of the place shown beside the panel of the assistant: narrower, the panel floats
const ASSISTANT_MAIN_WIDTH_MIN = 620;

const heldByKey = new Map();

// what a portal keeps as long as the page: made once for a key, and again when it is of another page
// (isSame says whether what is held is still of the one asking)
function heldGet(key, isSame, make) {
	const held = heldByKey.get(key);
	if (held && isSame(held)) return held;
	const made = make();
	heldByKey.set(key, made);
	return made;
}

// the portal's own place, Edit and reading wired to the store: the same for both hosts
function usePortalWire(store, portal, isServed) {
	const isEditing = Boolean(portal?.isEditing);
	useEffect(() => { store.goSet((at, option) => portal?.atSet?.(at, option)); }, [store, portal]);
	useEffect(() => { store.editSetFnSet(portal?.editSet ? (isOn) => portal.editSet(isOn) : null); }, [store, portal]);
	useEffect(() => { store.editingSet(isEditing); }, [store, isEditing]);
	// Edit is on from the start, once a page (WorkbenchStore.js isEditWanted)
	const isEditOffered = Boolean(portal?.editSet);
	useEffect(() => {
		if (!isServed || !isEditOffered || store.isEditStarted) return;
		store.isEditStarted = true;
		if (store.isEditWanted && !isEditing) portal.editSet(true);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- once: from then on Edit is what the person switches
	}, [store, isServed, isEditOffered]);
	useEffect(() => {
		if (!isServed) return undefined;
		if (store.status === 'idle' || store.status === 'error') void store.load();
		store.start();
		return () => store.stop();
	}, [store, isServed]);
	const at = portal?.at ?? '';
	useEffect(() => { store.placeApply(at); }, [store, at]);
}

// what stands in the place of the workbench while the cloud is read, or was not
function loadBodyOf(store) {
	if (store.status === 'idle' || (store.status === 'loading' && !store.captureList.length && !store.targetList.length)) {
		return <WorkbenchAccess title="Reading your pages and recipes…"><CircularProgress size={18} /></WorkbenchAccess>;
	}
	if (store.status === 'error') {
		return (
			<WorkbenchAccess title="Your pages and recipes were not read" says={store.refusal} isError>
				<Button variant="outlined" size="small" onClick={() => void store.load()}>Try again</Button>
			</WorkbenchAccess>
		);
	}
	return null;
}

// ----------------------------------------------------------------------- a doc page

// what the requirement of the page says of the account: null when it may be asked
function accessOf(require) {
	const status = require?.state?.status ?? 'backendMissing';
	const message = require?.state?.message ?? '';
	if (status === 'met' || status === 'noInstance') return null;
	if (status === 'loading') return { title: 'Reaching the service…', says: '', isWaiting: true };
	if (status === 'signedOut') return { title: 'Sign in to work on your pages', says: 'Your pages, recipes and results are kept for your account alone. Sign in at the top right.' };
	if (status === 'refused' || status === 'notAllowed') return { title: 'This account is not served here', says: message || 'The account signed in may not use Tab Utils.', isError: true };
	if (status === 'templateMissing') return { title: 'Tab Utils is not offered to this account', says: message, isError: true };
	if (status === 'down') return { title: 'The service was not reached', says: message || 'Check the connection, then try again.', isError: true };
	return { title: 'This page names no service', says: message || 'The doc page does not say where the tab cloud is (.doc-page/service.yaml).', isError: true };
}

const ExtractPortalOfDocPage = observer(function ExtractPortalOfDocPage({ data = {}, config = {} }) {
	const stores = useDocStores();
	const portal = config.portal;
	const ref = config.objectFrontend?.ref ?? data.ref ?? '';
	const { store, assistant } = useMemo(() => heldGet(`page:${ref}`, (held) => held.stores === stores, () => {
		const made = new WorkbenchStore({ api: extractApiBuild(transportAccountBuild({ serviceStore: stores.serviceStore, templateName: TEMPLATE_NAME })) });
		return { store: made, assistant: new ExtractAssistantStore({ host: made, serviceStore: stores.serviceStore }), stores };
	}), [ref, stores]);
	const serviceStore = stores.serviceStore;
	const require = serviceStore?.requireGet?.(TEMPLATE_NAME);
	const backend = serviceStore?.backendGet?.(require?.state?.backendId);
	const providerRef = serviceStore?.backendProviderRefGet?.(backend) ?? '';
	const access = accessOf(require);
	usePortalWire(store, portal, access === null);

	const body = access
		? <WorkbenchAccess title={access.title} says={access.says} isError={access.isError}>{access.isWaiting ? <CircularProgress size={18} /> : null}</WorkbenchAccess>
		: loadBodyOf(store);
	return (
		<Workbench store={store} access={body} device={portal?.device}
			barLeading={portal?.isSwitcherOffered ? <PortalSwitcher /> : null}
			barAction={<ExtractAssistantToggle assistant={assistant} />}
			barTrailing={providerRef ? <AuthSessionLine providerRef={providerRef} isNameShown={false} reason="Your pages, recipes and results are kept for your account." /> : null}
			end={<ExtractAssistant assistant={assistant} config={{ mainWidthMin: ASSISTANT_MAIN_WIDTH_MIN }} />} />
	);
});

// --------------------------------------------------------------------- the extension

// what the extension says of the cloud: null when it may be asked
function accessOfExtension(cloud, host) {
	if (cloud.status === 'loading') return { title: 'Reaching the tab cloud…', says: '', isWaiting: true };
	if (cloud.isReady) return null;
	if (cloud.reason === 'pluginOff') return { title: 'Page Extract is turned off', says: 'Turn it on in the popup of Tab Utils (Common, Plugins), then come back to this page.', actionLabel: 'Open Tab Utils', action: host.popupOpen };
	if (cloud.reason === 'signedOut') return { title: 'Sign in to the tab cloud', says: 'Recipes, and what they find, are kept in your tab cloud. Sign in from Tab Utils (its Common tab), then come back to this page.', actionLabel: 'Open Tab Utils', action: host.popupOpen };
	return { title: 'The tab cloud was not reached', says: cloud.message || 'Check the connection, then try again.', isError: true, actionLabel: 'Try again', action: cloud.read };
}

const ExtractPortalOfExtension = observer(function ExtractPortalOfExtension({ config = {} }) {
	const portal = config.portal;
	const { host, store, assistant } = useMemo(() => heldGet('extension', () => true, () => {
		const hostMade = extensionHostBuild();
		const made = new WorkbenchStore({ api: extractApiBuild(hostMade.transport), tabSource: hostMade.tabSource });
		// no service layer of a doc page here: a model is asked from the page, with a key of the person's own
		return { host: hostMade, store: made, assistant: new ExtractAssistantStore({ host: made, storageKey: 'tab-utils-extract.assistant.extension' }) };
	}), []);
	const [cloud, cloudSet] = useState({ status: 'loading', isReady: false, reason: '', userName: '', message: '' });
	useEffect(() => {
		let isLive = true;
		const read = async () => {
			const state = await host.stateGet();
			if (isLive) cloudSet((before) => (before.isReady === state.isReady && before.reason === state.reason && before.userName === state.userName && before.status === 'ready' ? before : { status: 'ready', ...state }));
		};
		void read();
		// signed in or out in the popup, a plugin turned on or off: read again
		const stop = host.changeListen(() => { void read(); });
		return () => { isLive = false; stop(); };
	}, [host]);
	const access = accessOfExtension({ ...cloud, read: () => { cloudSet({ ...cloud, status: 'loading' }); void host.stateGet().then((state) => cloudSet({ status: 'ready', ...state })); } }, host);
	const isServed = access === null;
	usePortalWire(store, portal, isServed);
	// a page opened to extract a tab is opened to work: Edit is on (the press that opened it asked for the capture)
	const at = portal?.at ?? '';
	useEffect(() => {
		if (placeRead(at).kind === PLACE_TAB && portal?.editSet && !portal.isEditing) portal.editSet(true);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- once for the place the page was opened at
	}, [at]);

	const body = access ? (
		<WorkbenchAccess title={access.title} says={access.says} isError={access.isError}>
			{access.isWaiting ? <CircularProgress size={18} /> : null}
			{access.action ? <Button variant="outlined" size="small" onClick={access.action}>{access.actionLabel}</Button> : null}
		</WorkbenchAccess>
	) : loadBodyOf(store);
	return (
		<Workbench store={store} access={body} device={portal?.device}
			barAction={<ExtractAssistantToggle assistant={assistant} />}
			barTrailing={cloud.userName ? <Typography variant="body2" color="text.secondary" noWrap title="The account of the tab cloud, signed in from Tab Utils">{cloud.userName}</Typography> : null}
			end={<ExtractAssistant assistant={assistant} config={{ mainWidthMin: ASSISTANT_MAIN_WIDTH_MIN }} />} />
	);
});

export function ExtractPortal(props) {
	return extensionHostIs() ? <ExtractPortalOfExtension {...props} /> : <ExtractPortalOfDocPage {...props} />;
}
