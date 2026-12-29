import { observer } from 'mobx-react-lite';
import { Sparkles } from 'lucide-react';
import { ToggleButton, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { AgentConfirmControl } from '@react-doc-package/ai-utils/comp-mdx/confirm/AgentConfirmControl.jsx';
import { AssistantDock } from '@react-doc-package/ai-utils/comp-mdx/place/AssistantDock.jsx';
import { AssistantPanel } from '@react-doc-package/ai-utils/comp-mdx/service/AssistantPanel.jsx';
import './ExtractAssistant.css';

// The assistant of the workbench, as a panel (../../doc/README.md#the-assistant): a conversation
// with a language model that works in the workbench through its tools (extract-tool.js). The
// workbench puts it at the right of the place shown: it stands beside it, or floats over it, as
// the person chooses in its head (ai-utils: AssistantDock). The panel, its box, the keys, the
// model and the loop that runs the tools are ai-utils'; here: the words around the panel.
//
//   assistant            the ExtractAssistantStore of the workbench
//   config.mainWidthMin  the least width of the place shown beside the panel: narrower, it floats

const CONFIRM_LABEL = {
	delete: 'Removing a recipe',
	write: 'Saving, proving and keeping',
};
const EMPTY_TEXT_COMMON = 'Ask for the content of the page that is open: “try the recipes on this page”, “this recipe misses the code blocks, mend it”, “write a recipe for this page”, “just extract this one page”. The assistant reads the page in parts (never whole), tries recipes and reads what they miss, and writes and tunes recipes; it saves and keeps things only while Edit is on.';

export const ExtractAssistant = observer(function ExtractAssistant({ assistant, config = {} }) {
	if (!assistant) return null;
	const commandList = [{
		name: 'new',
		label: 'New conversation',
		description: 'Start a new conversation; this one stays kept, and is taken up again from the list of conversations',
		run: () => assistant.conversationNew(),
	}];
	const confirmControl = <AgentConfirmControl data={{ store: assistant.confirm }} config={{ labelGet: (kind) => CONFIRM_LABEL[kind.id] ?? '' }} />;
	return (
		<AssistantDock data={{ store: assistant.place }} config={{ title: 'Assistant', panelId: 'tabUtilsExtractAssistant', className: 'tab-utils-extract-assistant', mainWidthMin: config.mainWidthMin }}>
			{({ placement, headTrailing }) => (
				<AssistantPanel
					data={{ store: assistant.agent, conversations: assistant.conversations, boxStore: assistant.box }}
					config={{
						title: placement === 'side' ? 'Assistant' : '',
						...(placement === 'side' ? { headTrailing: <>{confirmControl}{headTrailing}</> } : { headExtra: confirmControl }),
						emptyText: assistant.isAccountPlace
							? `${EMPTY_TEXT_COMMON} What you type and what it reads of your pages go to the model you choose, through the service of this site. Your conversations are kept for your account.`
							: `${EMPTY_TEXT_COMMON} What you type and what it reads of your pages go to the model you choose, with a key of your own. Your conversations are kept in this browser.`,
						placeholder: 'Ask about the page that is open, or for a recipe',
						commandList,
					}}
				/>
			)}
		</AssistantDock>
	);
});

// the button that shows and hides the assistant, for the bar of the workbench: a state of the
// workbench (shown or not), so it is marked while the panel is shown
export const ExtractAssistantToggle = observer(function ExtractAssistantToggle({ assistant }) {
	if (!assistant) return null;
	const isOpen = assistant.place.isOpen;
	return (
		<Tooltip describeChild title={isOpen ? 'Hide the assistant: the conversation stays as it is' : 'An assistant that works in the workbench with you: it reads the page that is open in parts, tries recipes, writes and tunes them'}>
			<ToggleButton size="small" value="assistant" className="tab-utils-extract-assistant-toggle" selected={isOpen} onChange={() => assistant.place.toggle()}>
				<Sparkles size={14} aria-hidden="true" />
				<span>Assistant</span>
			</ToggleButton>
		</Tooltip>
	);
});
