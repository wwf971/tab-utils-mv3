// The apis of the tab cloud the workbench asks, in memory: what the store is tested on without a
// service. It keeps the rules of the cloud that matter to the workbench (a recipe is proven only by
// its latest run of the version it has; what a proven recipe says is not changed); the cloud
// itself is tested by ../../backend_aws/test.py.

const ok = (data) => ({ code: 0, message: '', data });
const fail = (code, message, data = null) => ({ code, message, data });

export function fakeCloudBuild({ captureList = [] } = {}) {
	let count = 0;
	const idMake = (kind) => `${kind}${String(++count).padStart(3, '0')}`;
	const cloud = { captureList: [...captureList], targetList: [], recipeList: [], extractList: [], callList: [] };
	const stateOf = (recipe) => recipe.stateList[recipe.stateList.length - 1].state;
	const recipeSay = (recipe, isContent) => ({ ...recipe, state: stateOf(recipe), content: isContent ? JSON.parse(recipe.content) : undefined });
	const said = (name, answer) => { cloud.callList.push(name); return Promise.resolve(answer); };
	const api = {
		captureListAll: () => said('captureList', ok({ list: cloud.captureList, total: cloud.captureList.length, head: { countMax: 5000, byteTotal: 0 } })),
		captureGet: (captureId) => said('captureGet', ok({ capture: cloud.captureList.find((one) => one.captureId === captureId), url: `memory:${captureId}` })),
		targetList: () => said('targetList', ok({ targetList: cloud.targetList.map((target) => ({ ...target, recipeCount: cloud.recipeList.filter((one) => one.targetId === target.targetId).length, recipeProvenCount: cloud.recipeList.filter((one) => one.targetId === target.targetId && stateOf(one) === 'proven').length })), countMax: 200 })),
		targetCreate: ({ name, description, urlPatternList, zoneMin }) => {
			if (cloud.targetList.some((one) => one.name.toLowerCase() === name.toLowerCase())) return said('targetCreate', fail(-2, `a target is already called ${name}`, { reason: 'nameTaken' }));
			const target = { targetId: idMake('t'), name, description, urlPatternList, timeCreateMs: Date.now(), zoneMin };
			cloud.targetList.push(target);
			return said('targetCreate', ok({ target: { ...target, recipeCount: 0, recipeProvenCount: 0 } }));
		},
		recipeList: () => said('recipeList', ok({ recipeList: cloud.recipeList.map((recipe) => recipeSay(recipe, false)), countMax: 2000 })),
		recipeGet: (recipeId) => {
			const recipe = cloud.recipeList.find((one) => one.recipeId === recipeId);
			return said('recipeGet', recipe ? ok({ recipe: recipeSay(recipe, true) }) : fail(-3, 'no such recipe'));
		},
		recipeCreate: ({ targetId, name, content, description, pageUrl, by, model, zoneMin }) => {
			if (!cloud.targetList.some((one) => one.targetId === targetId)) return said('recipeCreate', fail(-3, 'no such target'));
			const recipe = { recipeId: idMake('r'), targetId, name, description, pageUrl, by, model, version: 1, content: JSON.stringify(content), timeCreateMs: Date.now(), zoneMin,
				stateList: [{ state: 'draft', timeMs: Date.now(), zoneMin, by, version: 1, captureId: '', note: '' }], runList: [] };
			cloud.recipeList.unshift(recipe);
			return said('recipeCreate', ok({ recipe: recipeSay(recipe, true) }));
		},
		recipeSet: (recipeId, { name, description, content, pageUrl }) => {
			const recipe = cloud.recipeList.find((one) => one.recipeId === recipeId);
			if (!recipe) return said('recipeSet', fail(-3, 'no such recipe'));
			if (content !== undefined && JSON.stringify(content) !== recipe.content) {
				if (stateOf(recipe) === 'proven') return said('recipeSet', fail(-8, 'a proven recipe is not changed', { reason: 'proven' }));
				recipe.content = JSON.stringify(content);
				recipe.version += 1;
			}
			Object.assign(recipe, Object.fromEntries(Object.entries({ name, description, pageUrl }).filter(([, value]) => value !== undefined)));
			return said('recipeSet', ok({ recipe: recipeSay(recipe, true) }));
		},
		recipeRunKeep: (recipeId, run) => {
			const recipe = cloud.recipeList.find((one) => one.recipeId === recipeId);
			if (!recipe) return said('recipeRunKeep', fail(-3, 'no such recipe'));
			if (run.version !== recipe.version) return said('recipeRunKeep', fail(-8, 'the run told is of another version', { reason: 'versionStale' }));
			const capture = cloud.captureList.find((one) => one.captureId === run.captureId);
			recipe.runList.push({ ...run, timeMs: Date.now(), captureTitle: capture?.title ?? '', captureUrl: capture?.url ?? '' });
			return said('recipeRunKeep', ok({ recipe: recipeSay(recipe, false), run }));
		},
		recipeStateSet: (recipeId, { state, note, by, zoneMin }) => {
			const recipe = cloud.recipeList.find((one) => one.recipeId === recipeId);
			if (!recipe) return said('recipeStateSet', fail(-3, 'no such recipe'));
			if (state === stateOf(recipe)) return said('recipeStateSet', ok({ recipe: recipeSay(recipe, false) }));
			let captureId = '';
			if (state === 'proven') {
				const run = recipe.runList[recipe.runList.length - 1];
				if (!run) return said('recipeStateSet', fail(-8, 'run it first', { reason: 'notRun' }));
				if (run.version !== recipe.version) return said('recipeStateSet', fail(-8, 'it changed since its latest run', { reason: 'runStale' }));
				if (!run.isPassed) return said('recipeStateSet', fail(-8, 'its latest run did not pass', { reason: 'runFailed' }));
				captureId = run.captureId;
			}
			recipe.stateList.push({ state, timeMs: Date.now(), zoneMin, by, version: recipe.version, captureId, note });
			return said('recipeStateSet', ok({ recipe: recipeSay(recipe, false) }));
		},
		recipeRemove: (recipeIdList) => {
			cloud.recipeList = cloud.recipeList.filter((one) => !recipeIdList.includes(one.recipeId));
			return said('recipeRemove', ok({ recipeIdList }));
		},
		captureRemove: (captureIdList) => {
			const goneList = captureIdList.filter((id) => !cloud.captureList.some((one) => one.captureId === id));
			if (goneList.length) return said('captureRemove', fail(-3, 'no such capture', { captureIdList: goneList }));
			cloud.captureList = cloud.captureList.filter((one) => !captureIdList.includes(one.captureId));
			return said('captureRemove', ok({ captureIdList }));
		},
		targetRemove: (targetId) => {
			const count = cloud.recipeList.filter((one) => one.targetId === targetId).length;
			cloud.targetList = cloud.targetList.filter((one) => one.targetId !== targetId);
			cloud.recipeList = cloud.recipeList.filter((one) => one.targetId !== targetId);
			return said('targetRemove', ok({ targetId, recipeRemovedCount: count }));
		},
		extractRemove: (extractIdList) => {
			cloud.extractList = cloud.extractList.filter((one) => !extractIdList.includes(one.extractId));
			return said('extractRemove', ok({ extractIdList }));
		},
		extractListAll: () => said('extractList', ok({ list: cloud.extractList, total: cloud.extractList.length, head: { countMax: 20000, byteTotal: 0 } })),
		extractKeep: (params) => {
			const extract = { extractId: idMake('e'), ...params, messageCount: params.content.messageList.length, timeCreateMs: Date.now() };
			cloud.extractList.unshift(extract);
			return said('extractKeep', ok({ extract }));
		},
	};
	return { api, cloud };
}
