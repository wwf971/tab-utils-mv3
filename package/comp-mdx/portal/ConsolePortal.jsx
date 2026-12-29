import { useEffect, useMemo } from 'react';
import { observer } from 'mobx-react-lite';
import { AuthSessionLine, PortalSwitcher, useDocStores } from '@wwf971/react-doc';
import { Button, CircularProgress } from '@wwf971/react-comp-misc/mui/material.js';
import { ConsoleStore } from '../console/ConsoleStore.js';
import { ConsoleAccess, ConsoleView } from '../console/ConsoleView.jsx';
import { TEMPLATE_NAME, tabUtilsApiBuild, transportAccountBuild } from '../console/tab-utils-api.js';

// The portal Console of a cloud (../../doc/README.md#the-console): what the account signed in keeps at
// the tab cloud, shown and changed in the whole window. What it draws is ConsoleView; here: who is
// asked (the one cloud of the account, through the service layer of the page), whether the account is
// served, and the portal's Edit, which the console's View / Edit switches (one edit mode: the
// portal's, config.portal.isEditing; nothing changes while it is off).
//
// The store lives as long as the page; the place shown is the place of the portal, so Back and
// Forward walk it and an address names it.

const storeByKey = new Map();

function consoleStoreGet(ref, stores) {
	const held = storeByKey.get(ref);
	if (held && held.stores === stores) return held.store;
	const store = new ConsoleStore({ api: tabUtilsApiBuild(transportAccountBuild({ serviceStore: stores.serviceStore, templateName: TEMPLATE_NAME })) });
	storeByKey.set(ref, { stores, store });
	return store;
}

// what the requirement of the page says of the account: null when it may be asked
export function accessOf(require) {
	const status = require?.state?.status ?? 'backendMissing';
	const message = require?.state?.message ?? '';
	if (status === 'met' || status === 'noInstance') return null;
	if (status === 'loading') return { title: 'Reaching the service…', says: '', isWaiting: true };
	if (status === 'signedOut') return { title: 'Sign in to see your tab cloud', says: 'Your windows, tabs and bookmarks are kept for your account alone. Sign in at the top right.' };
	if (status === 'refused' || status === 'notAllowed') return { title: 'This account is not served here', says: message || 'The account signed in may not use Tab Utils.', isError: true };
	if (status === 'templateMissing') return { title: 'Tab Utils is not offered to this account', says: message, isError: true };
	if (status === 'down') return { title: 'The service was not reached', says: message || 'Check the connection, then try again.', isError: true };
	return { title: 'This page names no service', says: message || 'The doc page does not say where the tab cloud is (.doc-page/service.yaml).', isError: true };
}

export const ConsolePortal = observer(function ConsolePortal({ data = {}, config = {} }) {
	const stores = useDocStores();
	const portal = config.portal;
	const ref = config.objectFrontend?.ref ?? data.ref ?? '';
	const store = useMemo(() => consoleStoreGet(ref, stores), [ref, stores]);
	const serviceStore = stores.serviceStore;
	const require = serviceStore?.requireGet?.(TEMPLATE_NAME);
	const backend = serviceStore?.backendGet?.(require?.state?.backendId);
	const providerRef = serviceStore?.backendProviderRefGet?.(backend) ?? '';
	const access = accessOf(require);
	const isServed = access === null;
	const isEditing = Boolean(portal?.isEditing);

	useEffect(() => { store.goSet((at, option) => portal?.atSet?.(at, option)); }, [store, portal]);
	useEffect(() => { store.editSetFnSet(portal?.editSet ? (isOn) => portal.editSet(isOn) : null); }, [store, portal]);
	useEffect(() => { store.editingSet(isEditing); }, [store, isEditing]);
	useEffect(() => {
		if (!isServed) return undefined;
		if (store.status === 'idle' || store.status === 'error') void store.load();
		store.start();
		return () => store.stop();
	}, [store, isServed]);
	const at = portal?.at ?? '';
	useEffect(() => { store.placeApply(at); }, [store, at]);

	let body = null;
	if (access) {
		body = <ConsoleAccess title={access.title} says={access.says} isError={access.isError}>{access.isWaiting ? <CircularProgress size={18} /> : null}</ConsoleAccess>;
	} else if (store.status === 'idle' || (store.status === 'loading' && !store.count)) {
		body = <ConsoleAccess title="Reading your tab cloud…"><CircularProgress size={18} /></ConsoleAccess>;
	} else if (store.status === 'error') {
		body = (
			<ConsoleAccess title="Your tab cloud was not read" says={store.refusal.text} isError>
				<Button variant="outlined" size="small" onClick={() => void store.load()}>Try again</Button>
			</ConsoleAccess>
		);
	}
	return (
		<ConsoleView store={store} access={body} device={portal?.device}
			barLeading={portal?.isSwitcherOffered ? <PortalSwitcher /> : null}
			barTrailing={providerRef ? <AuthSessionLine providerRef={providerRef} isNameShown={false} reason="Your tab cloud is kept for your account." /> : null} />
	);
});
