//#region src/features/kitchen_planner/machining/config.js
var MACHINING_CONFIG = {
	backGroove: {
		depth: 8,
		setback: 18,
		widthClearance: 1,
		backClearance: 1,
		shelfClearance: 10
	},
	hinge: {
		cupDiameter: 35,
		cupDepth: 13,
		edgeDistance: 22.5,
		endDistance: 100
	},
	shelfPins: {
		diameter: 5,
		depth: 12,
		frontDistance: 37,
		backDistance: 37,
		pitch: 32,
		shelfPinOffset: 3
	},
	confirmat: {
		faceDiameter: 7,
		edgeDiameter: 5,
		edgeDepth: 45,
		endDistance: 50,
		middleOverLength: 400,
		maxSpacing: 250,
		shortJointMax: 150,
		shortJointEndDistance: 30,
		skipFaceHolesOnExposedSides: false
	},
	ledGroove: {
		width: 19,
		depth: 12.5,
		backDistance: 20,
		shelfFrontDistance: 30
	}
};
function mergeConfig(base, overrides = {}) {
	const out = { ...base };
	Object.entries(overrides || {}).forEach(([k, v]) => {
		out[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object" ? {
			...base[k],
			...v
		} : v;
	});
	return out;
}
function blindPanelWidth(cab) {
	const w = Number(cab?.blindWidth);
	return w > 0 ? w : 650;
}
function blindSideOf(cab) {
	return cab?.blindSide === "right" ? "right" : "left";
}
//#endregion
//#region src/features/kitchen_planner/accessories.js
var SPEC_FIELDS = [
	"name",
	"sku",
	"brand",
	"category",
	"subtype",
	"compatible_cabinet_types",
	"min_width",
	"max_width",
	"fixed_widths",
	"min_height",
	"max_height",
	"min_depth",
	"min_door_opening",
	"replaces_shelves",
	"replaces_hinges",
	"front_split",
	"hardware_lines",
	"mechanism_table",
	"price",
	"currency"
];
var num$1 = (v) => v === null || v === void 0 || v === "" ? null : Number(v);
function accessorySpec(acc) {
	const spec = {};
	SPEC_FIELDS.forEach((k) => {
		spec[k] = acc[k] ?? null;
	});
	spec.compatible_cabinet_types = Array.isArray(acc.compatible_cabinet_types) ? acc.compatible_cabinet_types : [];
	spec.fixed_widths = Array.isArray(acc.fixed_widths) ? acc.fixed_widths : [];
	spec.hardware_lines = Array.isArray(acc.hardware_lines) ? acc.hardware_lines : [];
	spec.mechanism_table = Array.isArray(acc.mechanism_table) ? acc.mechanism_table : [];
	return spec;
}
function cabinetAccessories(cab) {
	return Array.isArray(cab?.accessories) ? cab.accessories.filter((a) => a && a.spec) : [];
}
function cabinetAccessoryKind(cab) {
	if (!cab) return null;
	if (cab.subtype === "Blind" && cab.category !== "tall") return "blind_corner";
	if (cab.category === "vanity") return "base";
	return cab.category || null;
}
function accessoriesReplaceShelves(cab) {
	return cabinetAccessories(cab).some((a) => a.spec.replaces_shelves);
}
function accessoriesReplaceHinges(cab) {
	return cabinetAccessories(cab).some((a) => a.spec.replaces_hinges);
}
var qtyOf = (entry) => Math.max(1, Number(entry.qty) || 1);
function subtypeKey(spec) {
	return String(spec?.subtype || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
var PULL_OUT_CATEGORIES = ["pull_out_basket", "bottle_pull_out"];
function pullOutEntry(cab) {
	if (!cab || cabinetAccessoryKind(cab) !== "base") return null;
	return cabinetAccessories(cab).find((a) => PULL_OUT_CATEGORIES.includes(a.spec.category)) || null;
}
function isBottlePullOut(entry) {
	return entry?.spec?.category === "bottle_pull_out";
}
function pullOutTiers(entry) {
	const n = Math.round(Number(entry?.options?.tiers));
	return Number.isFinite(n) && n >= 1 ? Math.min(3, n) : 2;
}
function pullOutMount(entry) {
	const m = entry?.options?.mount;
	if (m === "front" || m === "door") return m;
	return isBottlePullOut(entry) ? "front" : "door";
}
var perUnitFactor = (entry) => entry?.spec?.category === "pull_out_basket" ? pullOutTiers(entry) : 1;
function liftEntry(cab) {
	if (!cab || cab.category !== "wall") return null;
	return cabinetAccessories(cab).find((a) => a.spec.category === "lift_up") || null;
}
function liftIsBiFold(entry) {
	return !!entry && (entry.spec.front_split === "two_fronts" || subtypeKey(entry.spec) === "bi_fold");
}
function liftSplit(entry) {
	const pct = Number(entry?.options?.splitPct);
	return Number.isFinite(pct) ? Math.min(80, Math.max(20, pct)) / 100 : .5;
}
function biFoldHeights(frontH, split) {
	const usable = frontH - 3;
	const upper = Math.round(usable * (1 - split) * 10) / 10;
	return {
		upper,
		lower: Math.round((usable - upper) * 10) / 10
	};
}
var CORE_DENSITY = {
	particleboard: 650,
	mdf: 750,
	hdf: 850,
	plywood: 600,
	solid_wood: 700,
	compact: 1400,
	quartz: 2400,
	natural_stone: 2700,
	porcelain: 2400,
	glass: 2500
};
var DEFAULT_DENSITY = 700;
function liftFrontWeightKg(cab, materialsMap = {}) {
	const mat = cab?.frontMaterialCode && materialsMap[cab.frontMaterialCode] || null;
	const thickness = Number(mat?.board_thickness) || Number(cab?.frontMaterialThickness) || 18;
	const density = Number(mat?.density_kg_m3) || CORE_DENSITY[mat?.core_material] || DEFAULT_DENSITY;
	const area = Math.max(0, (Number(cab?.width) || 0) - 3) * Math.max(0, (Number(cab?.height) || 0) - 3) / 1e6;
	return Math.round(area * thickness / 1e3 * density * 10) / 10;
}
var within = (v, lo, hi) => (num$1(lo) == null || v >= num$1(lo)) && (num$1(hi) == null || v <= num$1(hi));
function pickLiftMechanism(cab, entry, materialsMap = {}) {
	const table = entry?.spec?.mechanism_table || [];
	if (!table.length) return null;
	const H = Number(cab.height) || 0;
	const kg = liftFrontWeightKg(cab, materialsMap);
	const row = table.find((r) => within(H, r.min_height, r.max_height) && within(kg, r.min_weight, r.max_weight));
	return row ? {
		row,
		weightKg: kg
	} : {
		none: true,
		weightKg: kg
	};
}
function accessoryCost(cab, { materialsMap = {} } = {}) {
	const rows = [];
	const unpriced = [];
	let total = 0;
	cabinetAccessories(cab).forEach((entry) => {
		const q = qtyOf(entry);
		const pick = entry.spec.category === "lift_up" ? pickLiftMechanism(cab, entry, materialsMap) : null;
		const unit = num$1(pick?.row?.price) ?? num$1(entry.spec.price);
		if (unit == null) unpriced.push(entry.spec.name);
		const units = q * perUnitFactor(entry);
		const cost = Math.round((unit || 0) * units * 1e3) / 1e3;
		total += cost;
		const name = pick?.row?.name ? `${entry.spec.name} · ${pick.row.name}` : entry.spec.name;
		rows.push({
			name,
			qty: units,
			unit: unit ?? 0,
			cost,
			unpriced: unit == null
		});
	});
	return {
		rows,
		total: Math.round(total * 100) / 100,
		unpriced
	};
}
//#endregion
//#region src/features/kitchen_planner/heights.js
function legHeightFor(cab) {
	const own = cab?.skirtingHeight;
	if (own !== void 0 && own !== null && own !== "" && Number.isFinite(Number(own))) return Number(own);
	return cab?.baseHeight === 720 ? 150 : 80;
}
var BUILTIN_HEIGHT_STANDARDS = [{
	id: "h720",
	name: "H720",
	base_height_mm: 720,
	skirting_height_mm: 150,
	tall_height_mm: 2220,
	wall_heights_mm: [
		180,
		360,
		540,
		720,
		900,
		1080
	],
	default_wall_height_mm: 720,
	wall_mount: "fixed_bottom",
	wall_elevation_mm: 1470,
	drawer_small_mm: 180,
	drawer_big_mm: 360
}, {
	id: "h800",
	name: "H800",
	base_height_mm: 800,
	skirting_height_mm: 80,
	tall_height_mm: 2220,
	wall_heights_mm: [
		200,
		400,
		600,
		800,
		1e3,
		1200
	],
	default_wall_height_mm: 800,
	wall_mount: "fixed_bottom",
	wall_elevation_mm: 1480,
	drawer_small_mm: 200,
	drawer_big_mm: 400
}];
function standardForBaseHeight(baseHeight) {
	return BUILTIN_HEIGHT_STANDARDS[baseHeight === 720 ? 0 : 1];
}
function roomHeightStandard(projectDefaults, baseHeight) {
	const snap = projectDefaults?.heightStandard;
	if (snap && snap.base_height_mm) return snap;
	return standardForBaseHeight(baseHeight ?? projectDefaults?.baseHeight);
}
function wallElevationFor(standard, h) {
	if (standard?.wall_mount === "top_line") return wallTopFor(standard) - (Number(h) || 0);
	return standard?.wall_elevation_mm ?? 1470;
}
function wallTopFor(standard) {
	return standard?.wall_top_mm ?? (standard?.skirting_height_mm ?? 0) + (standard?.tall_height_mm ?? 2220);
}
function cabinetHeightStamp(standard) {
	return {
		baseHeight: standard.base_height_mm,
		skirtingHeight: standard.skirting_height_mm,
		tallHeight: standard.tall_height_mm,
		heightStandardId: standard.id,
		drawerSmall: standard.drawer_small_mm,
		drawerBig: standard.drawer_big_mm
	};
}
function projectHeightFields(standard) {
	const out = {
		...cabinetHeightStamp(standard),
		wallMount: standard.wall_mount || "fixed_bottom",
		heightStandard: { ...standard }
	};
	if (out.wallMount === "top_line") out.wallTop = wallTopFor(standard);
	else out.wallElevation = standard.wall_elevation_mm;
	return out;
}
function cabinetBaseHeight(cab) {
	return Number(cab?.baseHeight) || 800;
}
function cabinetDrawerSizes(cab) {
	const small = Number(cab?.drawerSmall), big = Number(cab?.drawerBig);
	return small > 0 && big > 0 ? {
		drawerSmall: small,
		drawerBig: big
	} : null;
}
function isLShape(cab) {
	return !!cab && cab.subtype === "L-Shape";
}
function lShapeLeg(cab) {
	const W = Number(cab.width) || 0;
	const D = Number(cab.depth) || 0;
	const want = Number(cab.legDepth) > 0 ? Number(cab.legDepth) : 560;
	const max = Math.max(100, Math.min(W, D) - 150);
	return Math.max(100, Math.min(want, max));
}
function lShapeDoorWidths(cab, panelT = 18) {
	const leg = lShapeLeg(cab);
	const round2 = (n) => Math.round(n * 100) / 100;
	return [round2((Number(cab.width) || 0) - leg - panelT - 3), round2((Number(cab.depth) || 0) - leg - panelT - 3)];
}
//#endregion
//#region src/features/kitchen_planner/formulaEngine.js
var T$2 = 18;
var BACK_T = 8;
var positiveOr = (v, fallback) => {
	const n = Number(v);
	return Number.isFinite(n) && n > 0 ? n : fallback;
};
var companyBack = {
	thickness: BACK_T,
	materialCode: null,
	construction: "surface"
};
function setCompanyBackPanel({ thickness, materialCode, construction } = {}) {
	companyBack = {
		thickness: positiveOr(thickness, BACK_T),
		materialCode: materialCode || null,
		construction: construction === "groove" ? "groove" : "surface"
	};
}
var DRAWER_BOX_T = 12;
var DRAWER_BOTTOM_T = 8;
var companyDrawer = {
	box: {
		materialCode: null,
		thickness: DRAWER_BOX_T
	},
	bottom: {
		materialCode: null,
		thickness: DRAWER_BOTTOM_T
	}
};
function setCompanyDrawerMaterials({ boxMaterialCode, boxThickness, bottomMaterialCode, bottomThickness } = {}) {
	companyDrawer = {
		box: {
			materialCode: boxMaterialCode || null,
			thickness: positiveOr(boxThickness, DRAWER_BOX_T)
		},
		bottom: {
			materialCode: bottomMaterialCode || null,
			thickness: positiveOr(bottomThickness, DRAWER_BOTTOM_T)
		}
	};
}
var DRAWER_BOTTOM_DEFAULTS = {
	widthDeduction: 25,
	depthDeduction: 80,
	thickness: 8
};
var DEFAULT_RUNNER_SIDE_CLEARANCE = 12.5;
var drawerSystemCatalog = [];
function setDrawerSystemCatalog(list) {
	drawerSystemCatalog = Array.isArray(list) ? list : [];
}
function drawerSystemFor(name, live = null) {
	const frozen = roomBack?.drawerSystems;
	if (frozen && Object.prototype.hasOwnProperty.call(frozen, name)) return {
		name,
		...frozen[name] || {}
	};
	return (live || drawerSystemCatalog).find((s) => s.name === name) || null;
}
function drawerBottomSpec(config) {
	const sys = drawerSystemFor(config.drawerSystem, config.drawerSystemSpec ? [config.drawerSystemSpec] : null);
	const pick = (v, d) => {
		const n = Number(v);
		return v !== null && v !== void 0 && v !== "" && Number.isFinite(n) && n >= 0 ? n : d;
	};
	return {
		widthDeduction: pick(sys?.bottom_width_deduction, DRAWER_BOTTOM_DEFAULTS.widthDeduction),
		depthDeduction: pick(sys?.bottom_depth_deduction, DRAWER_BOTTOM_DEFAULTS.depthDeduction),
		thickness: pick(sys?.bottom_thickness, DRAWER_BOTTOM_DEFAULTS.thickness) || DRAWER_BOTTOM_DEFAULTS.thickness
	};
}
function drawerRunnerClearance(config) {
	const v = drawerSystemFor(config.drawerSystem, config.drawerSystemSpec ? [config.drawerSystemSpec] : null)?.runner_side_clearance;
	const n = Number(v);
	return v !== null && v !== void 0 && v !== "" && Number.isFinite(n) && n >= 0 ? n : DEFAULT_RUNNER_SIDE_CLEARANCE;
}
var GLASS_T = 8;
var companyGlass = {
	thickness: GLASS_T,
	materialCode: null
};
function setCompanyGlass({ thickness, materialCode } = {}) {
	companyGlass = {
		thickness: positiveOr(thickness, GLASS_T),
		materialCode: materialCode || null
	};
}
var companyGlassDoor = { materialCode: null };
function getCompanyGlassDoor() {
	return companyGlassDoor;
}
function setCompanyGlassDoor({ materialCode } = {}) {
	companyGlassDoor = { materialCode: materialCode || null };
}
var isGlassDoorCabinet = (c) => c?.subtype === "Glass Door";
var hasWoodShelfOpenBox = (c) => isOpenBox(c) && c?.shelfMaterial === "wood";
var hasDoubleShelves = (c) => hasWoodShelfOpenBox(c) && !!c?.shelfDouble;
var shelfThicknessFor = (c) => hasDoubleShelves(c) ? 2 * T$2 : T$2;
var SHELF_LAYER = "Shelf layer (18mm)";
var hasGlassShelves = (c) => isOpenBox(c) && !hasWoodShelfOpenBox(c) || isGlassDoorCabinet(c);
var ledStripMetersFor = (c) => (c?.ledStripInterior ? 2 * (Number(c.height) || 0) / 1e3 : 0) + (c?.ledStripUnder ? (Number(c.width) || 0) / 1e3 : 0) + shelfLedMeters(c);
var shelfLedMeters = (c) => isOpenBox(c) && c?.ledStripShelves ? (shelfCountFor(c) + 1) * Math.max(0, (Number(c.width) || 0) - 40) / 1e3 : 0;
var SHELF_STD_GAP = 300;
var SHELF_MIN_GAP = 250;
var shelvesForGap = (c, gap, t = T$2) => Math.max(0, Math.floor((c.height - 36 - gap) / (gap + t)));
var maxShelvesFor = (c) => {
	if (!isShelfEligible(c)) return 0;
	if (isOvenMicroTower(c)) return shelvesForGap({ height: ovenMicroTowerSpec(c).upperClearH + 36 }, SHELF_MIN_GAP);
	if (c.subtype !== "Appliance Niche") return shelvesForGap(c, SHELF_MIN_GAP, shelfThicknessFor(c));
	const fit = nicheSectionsClearH(c).reduce((n, h) => n + shelvesForGap({ height: h + 36 }, SHELF_MIN_GAP), 0);
	return Math.max(fit, nicheStandardShelves(c));
};
function nicheStandardShelves(c) {
	const H = Number(c.height) || 0;
	return Math.max(0, 3 - Math.max(0, Math.ceil((2400 - H) / SHELF_STD_GAP)));
}
function nicheSectionsClearH(c) {
	const { lower, upper } = nicheDoorHeights(c);
	return [Math.max(0, lower - T$2), Math.max(0, upper + 3 - T$2)];
}
function ovenTowerFixedPanelZs(c) {
	const isDouble = c.subtype === "Double Oven";
	const bottom = isDouble ? 450 : Number(c.baseHeight) || 800;
	const top = bottom + OVEN_HEIGHT * (isDouble ? 2 : 1);
	return [
		round2$3(bottom - T$2),
		...isDouble ? [round2$3(bottom + OVEN_HEIGHT - T$2)] : [],
		...Number(c.height) - top >= 3 * T$2 ? [round2$3(top)] : []
	];
}
function hobOvenFrontH(c) {
	const h = round2$3(Number(c.height) - OVEN_HEIGHT - (c.doorStyle === "Gola" ? GOLA_FRONT_REDUCTION_MM : 3));
	return h >= 40 ? h : 0;
}
var OVEN_TOWER_SHELVES = {
	"Oven Tower": {
		lower: 1,
		upper: 2
	},
	"Double Oven": {
		lower: 0,
		upper: 1
	}
};
var OVEN_HEIGHT = 595;
function ovenTowerShelves(c) {
	const std = OVEN_TOWER_SHELVES[c?.subtype];
	if (!std) return {
		lower: 0,
		upper: 0
	};
	const isDouble = c.subtype === "Double Oven";
	const bottom = isDouble ? 450 : Number(c.baseHeight) || 800;
	const fits = (sectionH) => Math.max(0, Math.floor((sectionH - 2 * T$2 + T$2) / 218) - 1);
	const upperH = Number(c.height) > 0 ? Number(c.height) - bottom - OVEN_HEIGHT * (isDouble ? 2 : 1) : Infinity;
	return {
		lower: Math.min(std.lower, fits(bottom)),
		upper: Math.min(std.upper, fits(upperH))
	};
}
var ovenTowerShelfTotal = (c) => {
	const s = ovenTowerShelves(c);
	return s.lower + s.upper;
};
function shelfCountFor(c) {
	if (OVEN_TOWER_SHELVES[c?.subtype]) return ovenTowerShelfTotal(c);
	if (accessoriesReplaceShelves(c)) return 0;
	if (!isShelfEligible(c)) return 0;
	const standard = c.subtype === "Appliance Niche" ? nicheStandardShelves(c) : isOvenMicroTower(c) ? shelvesForGap({ height: ovenMicroTowerSpec(c).upperClearH + 36 }, SHELF_STD_GAP) : c.category === "tall" ? 4 : shelvesForGap(c, SHELF_STD_GAP);
	return Math.min(c.shelfCount ?? c.glassShelfCount ?? standard, maxShelvesFor(c));
}
function glassShelfSpec(c) {
	if (!hasGlassShelves(c)) return null;
	const qty = shelfCountFor(c);
	if (qty <= 0) return null;
	const back = resolveBackPanel();
	const g = MACHINING_CONFIG.backGroove;
	return {
		qty,
		width: Math.round(c.width - 40),
		depth: Math.round(hasBoxBoardBack(c) ? c.depth - 18 - T$2 - 10 : back.construction === "groove" ? c.depth - g.setback - (back.thickness + g.widthClearance) - g.shelfClearance : c.category === "wall" ? c.depth - 18 - back.thickness - 10 : c.depth - 33 - 10),
		thickness: companyGlass.thickness,
		materialCode: companyGlass.materialCode
	};
}
function cabinetBadges(cabinets) {
	const isNum = (b) => Number.isInteger(b) && b > 0;
	let next = cabinets.reduce((m, c) => isNum(c?.badge) ? Math.max(m, c.badge) : m, 0) + 1;
	return new Map(cabinets.map((c) => [c.id, isNum(c?.badge) ? c.badge : next++]));
}
var roomBack = null;
function roomBackPanel(settings) {
	if (!settings || typeof settings !== "object") return null;
	const frozenDrawers = "drawer_box_thickness_mm" in settings;
	return {
		drawerSystems: settings.drawer_systems && typeof settings.drawer_systems === "object" ? settings.drawer_systems : null,
		thickness: positiveOr(settings.back_panel_thickness_mm, BACK_T),
		materialCode: settings.back_panel_material_sku || null,
		construction: settings.back_construction === "groove" ? "groove" : "surface",
		drawer: frozenDrawers ? {
			box: {
				materialCode: settings.drawer_box_material_sku || null,
				thickness: positiveOr(settings.drawer_box_thickness_mm, DRAWER_BOX_T)
			},
			bottom: {
				materialCode: settings.drawer_bottom_material_sku || null,
				thickness: positiveOr(settings.drawer_bottom_thickness_mm, DRAWER_BOTTOM_T)
			}
		} : {
			box: {
				materialCode: void 0,
				thickness: DRAWER_BOX_T
			},
			bottom: {
				materialCode: void 0,
				thickness: DRAWER_BOTTOM_T
			}
		}
	};
}
function resolveDrawerMaterials() {
	if (!roomBack) return companyDrawer;
	const pick = (frozen, company) => ({
		thickness: frozen.thickness,
		materialCode: frozen.materialCode !== void 0 ? frozen.materialCode : company.thickness === frozen.thickness ? company.materialCode : null
	});
	return {
		box: pick(roomBack.drawer.box, companyDrawer.box),
		bottom: pick(roomBack.drawer.bottom, companyDrawer.bottom)
	};
}
function withRoomBackPanel(settings, fn) {
	const prev = roomBack;
	roomBack = roomBackPanel(settings);
	try {
		return fn();
	} finally {
		roomBack = prev;
	}
}
function resolveBackPanel() {
	return { ...roomBack || companyBack };
}
function isBackPanel(p) {
	return p.kind === "hdf_back";
}
var CONFIRMAT = "7x50mm";
var EDGE_BANDING = "1mm ABS";
var GOLA_CHANNEL_MM = 25;
var GOLA_FRONT_REDUCTION_MM = 30;
var BLIND_STILE_DEPTH = 75;
function isShelfEligible(cab) {
	if ([
		"vanity",
		"specialty",
		"accessories"
	].includes(cab.category)) return false;
	if ([
		"Drawers",
		"2Drw+Door",
		"Sink",
		"Double Sink",
		"Hob + Oven"
	].includes(cab.subtype)) return false;
	if ([
		"Filler",
		"Panel",
		"Toe Kick",
		"Side Panel",
		"Top Panel"
	].includes(cab.subtype)) return false;
	if (["Oven Tower", "Double Oven"].includes(cab.subtype)) return false;
	if (cab.subtype === "Hood Cabinet") return false;
	return [
		"base",
		"wall",
		"tall",
		"corner"
	].includes(cab.category);
}
var NON_CARCASS_SUBTYPES = [
	"Filler",
	"Panel",
	"Toe Kick",
	"Shelf",
	"Fridge",
	"Appliance"
];
var OVEN_MICRO_TOWER = "Oven + Microwave";
var isOvenMicroTower = (c) => c?.subtype === OVEN_MICRO_TOWER;
var OVEN_FRONT_H = 595;
var OMT_DEFAULTS = {
	drawerH: 400,
	grillH: 50,
	microH: 420,
	microW: 500
};
function ovenMicroTowerSpec(c) {
	const W = Number(c.width);
	const H = Number(c.height);
	const num = (v, d) => Number(v) > 0 ? Number(v) : d;
	const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
	const drawerH = round2$3(clamp(num(c.ovenMicroDrawerH, OMT_DEFAULTS.drawerH), 150, 800));
	const grillH = round2$3(clamp(num(c.ovenMicroGrillH, OMT_DEFAULTS.grillH), T$2, 150));
	const microH = round2$3(clamp(num(c.ovenMicroH, OMT_DEFAULTS.microH), 250, 700));
	const microW = round2$3(clamp(num(c.ovenMicroW, OMT_DEFAULTS.microW), 300, W - 2 * T$2));
	const sideW = round2$3((W - microW) / 2);
	const hasSides = sideW >= 30;
	const sideMode = c.ovenMicroSides === "doors" && sideW >= 100 ? "doors" : "filler";
	const ovenBottom = round2$3(drawerH + grillH);
	const microBottom = round2$3(ovenBottom + OVEN_FRONT_H);
	const microTop = round2$3(microBottom + microH);
	return {
		drawerH,
		grillH,
		microH,
		microW,
		sideW,
		hasSides,
		sideMode,
		ovenBottom,
		ovenH: OVEN_FRONT_H,
		microBottom,
		microTop,
		upperH: round2$3(H - microTop),
		upperClearH: round2$3(H - T$2 - microTop),
		microClearH: round2$3(microH - 2 * T$2),
		fixedPanelTops: [
			ovenBottom,
			round2$3(microBottom + T$2),
			microTop
		]
	};
}
function confirmatCount(length) {
	const c = MACHINING_CONFIG.confirmat;
	if (length <= c.shortJointMax) return 2;
	let gaps = Math.max(1, Math.ceil((length - 2 * c.endDistance) / c.maxSpacing));
	if (length > c.middleOverLength) gaps = Math.max(gaps, 2);
	return gaps + 1;
}
var APPLIANCE_NICHE = "Appliance Niche";
var NICHE_DEFAULT_OPENING = 600;
function nicheDoorHeights(c) {
	const H = Number(c.height);
	const bh = Number(c.baseHeight) || 800;
	const lower = Number(c.nicheLowerDoorH) > 0 ? Number(c.nicheLowerDoorH) : bh - (c.doorStyle === "Gola" ? GOLA_FRONT_REDUCTION_MM : 3);
	const upper = Number(c.nicheUpperDoorH) > 0 ? Number(c.nicheUpperDoorH) : Math.max(0, H - 3 - lower - NICHE_DEFAULT_OPENING);
	return {
		lower: round2$3(lower),
		upper: round2$3(upper),
		opening: round2$3(H - 3 - lower - upper)
	};
}
var HOOD_CABINET = "Hood Cabinet";
var isHoodCabinet = (c) => c?.subtype === HOOD_CABINET;
function hoodCabinetSpec(c) {
	const H = Number(c.height);
	const frontRaw = Number(c.hoodFrontH) > 0 ? Number(c.hoodFrontH) : 70;
	const frontH = round2$3(Math.min(Math.max(frontRaw, 20), Math.max(20, H - 100)));
	const shelfRaw = Number(c.hoodShelfH) > 0 ? Number(c.hoodShelfH) : 300;
	return {
		frontH,
		shelfZ: round2$3(Math.min(Math.max(shelfRaw, frontH), Math.max(frontH, H - 2 * T$2 - 50))),
		doorH: round2$3(H - frontH - 3)
	};
}
var APPLIANCE_SUBTYPES = [
	"Fridge",
	"Oven Tower",
	"Double Oven",
	OVEN_MICRO_TOWER,
	"Appliance",
	"Freestanding Oven",
	"Freestanding Fridge",
	"Freestanding Dishwasher",
	"Freestanding Hood"
];
function isCarcassCabinet(c) {
	return !NON_CARCASS_SUBTYPES.includes(c.subtype) && c.category !== "accessories";
}
function nonCarcassPieceDims(c) {
	if (c.subtype === "Top Panel") return {
		width: c.width,
		depth: c.depth || 321,
		thickness: c.panelThickness || c.height || 18
	};
	const isPanel = c.subtype === "Side Panel";
	return {
		width: fillerHeightMm(c),
		depth: isPanel ? c.depth || 581 : c.width,
		thickness: isPanel ? c.panelThickness || c.frontMaterialThickness || 18 : 18
	};
}
function fillerCleatDims(c) {
	return {
		width: Math.max(0, fillerHeightMm(c) - 3),
		depth: 100,
		thickness: 18
	};
}
function isGolaBaseFiller(c) {
	return c.subtype === "Filler" && c.doorStyle === "Gola" && c.height === c.baseHeight && (c.elevation || 0) === 0;
}
function fillerHeightMm(c) {
	return isGolaBaseFiller(c) ? c.height - GOLA_FRONT_REDUCTION_MM : c.height;
}
var FLOATING_CATEGORIES = [
	"base",
	"vanity",
	"corner",
	"tall"
];
function hangingHardware(width, category) {
	const W = Math.max(0, Number(width) || 0);
	const rails = category === "tall" ? 2 : 1;
	const perRail = 2 + Math.max(0, Math.ceil((W - 600) / 600));
	return {
		rail_m: Math.round(rails * W) / 1e3,
		brackets: rails * perRail
	};
}
function cabinetConfig(c) {
	return {
		width: c.width,
		height: c.height,
		depth: c.depth,
		material: c.material,
		doorStyle: c.doorStyle,
		shelves: hasGlassShelves(c) ? 0 : shelfCountFor(c),
		cabinetType: c.category,
		doorCount: c.doorCount,
		subtype: c.subtype,
		zonePreset: resolveZonePreset(c),
		drawerType: c.drawerType,
		drawerSystem: c.drawerSystem,
		drawerBoxConstruction: c.drawerBoxConstruction,
		baseHeight: c.baseHeight,
		skirtingHeight: c.skirtingHeight,
		heightStandardId: c.heightStandardId,
		drawerSmall: c.drawerSmall,
		drawerBig: c.drawerBig,
		openBoxMaterialSource: c.openBoxMaterialSource,
		shelfMaterial: c.shelfMaterial,
		shelfDouble: hasDoubleShelves(c),
		nicheLowerDoorH: c.nicheLowerDoorH,
		nicheUpperDoorH: c.nicheUpperDoorH,
		hoodFrontH: c.hoodFrontH,
		hoodShelfH: c.hoodShelfH,
		ovenMicroDrawerH: c.ovenMicroDrawerH,
		ovenMicroGrillH: c.ovenMicroGrillH,
		ovenMicroH: c.ovenMicroH,
		ovenMicroW: c.ovenMicroW,
		ovenMicroSides: c.ovenMicroSides,
		accessories: c.accessories,
		legDepth: c.legDepth,
		blindSide: c.blindSide,
		blindWidth: c.blindWidth,
		...c.floating && FLOATING_CATEGORIES.includes(c.category) ? { floating: true } : {}
	};
}
function round2$3(v) {
	return Math.round((v + Number.EPSILON) * 100) / 100;
}
function getDefaultDoorCount(width) {
	if (width < 600) return 1;
	if (width === 600) return 1;
	return 2;
}
function hasSingleDoorWidth(c) {
	if (!isCarcassCabinet(c) || isOpenBox(c) || APPLIANCE_SUBTYPES.includes(c.subtype)) return false;
	if (["Blind", "Hob + Oven"].includes(c.subtype)) return false;
	const zonePreset = resolveZonePreset(c);
	if (zonePreset) return zonePreset.zones.some((z) => z.type === "door") && zonePreset.doorCount !== 2;
	const n = c.doorCount ?? getDefaultDoorCount(c.width);
	return (c.category === "tall" && n > 1 ? Math.round(n / 2) : n) === 1;
}
function getHingeCount(doorHeight) {
	if (doorHeight <= 900) return 2;
	if (doorHeight <= 1400) return 3;
	if (doorHeight <= 2e3) return 4;
	return 5;
}
function buildZonePresets(spec) {
	let h, small, big;
	if (spec && typeof spec === "object" && spec.drawerSmall > 0 && spec.drawerBig > 0) {
		h = Number(spec.height) || 0;
		small = Number(spec.drawerSmall);
		big = Number(spec.drawerBig);
	} else {
		h = (spec && typeof spec === "object" ? spec.height : spec) >= 780 ? 800 : 720;
		small = h === 800 ? 200 : 180;
		big = h === 800 ? 400 : 360;
	}
	const huge = h;
	const doorBig = h - small;
	const doorSmall = h - 2 * small;
	return [
		{
			id: "1_big_drawer",
			labelKey: "zonePresetPicker.preset1BigDrawer",
			zones: [{
				type: "drawer",
				h: huge
			}]
		},
		{
			id: "2_drawers",
			labelKey: "zonePresetPicker.preset2Drawers",
			zones: [{
				type: "drawer",
				h: big
			}, {
				type: "drawer",
				h: big
			}]
		},
		{
			id: "4_drawers",
			labelKey: "zonePresetPicker.preset4Drawers",
			zones: [
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: small
				}
			]
		},
		{
			id: "2_small_1_big_drawer",
			labelKey: "zonePresetPicker.preset2Small1BigDrawer",
			zones: [
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: big
				}
			]
		},
		{
			id: "1_small_drawer_1_door",
			labelKey: "zonePresetPicker.preset1SmallDrawer1Door",
			zones: [{
				type: "drawer",
				h: small
			}, {
				type: "door",
				h: doorBig
			}],
			doorCount: 1
		},
		{
			id: "1_small_drawer_2_doors",
			labelKey: "zonePresetPicker.preset1SmallDrawer2Doors",
			zones: [{
				type: "drawer",
				h: small
			}, {
				type: "door",
				h: doorBig
			}],
			doorCount: 2
		},
		{
			id: "2_small_1_door",
			labelKey: "zonePresetPicker.preset2Small1Door",
			zones: [
				{
					type: "drawer",
					h: small
				},
				{
					type: "drawer",
					h: small
				},
				{
					type: "door",
					h: doorSmall
				}
			],
			doorCount: 1
		}
	];
}
var GOLA_SMALL_DRAWER_MAX_MM = 200;
function isLowerOfSmallPair(zones, i) {
	const cur = zones[i];
	if (!cur || cur.type !== "drawer" || cur.h > GOLA_SMALL_DRAWER_MAX_MM) return false;
	let runIndex = 0;
	for (let j = i - 1; j >= 0 && zones[j].type === "drawer" && zones[j].h === cur.h; j--) runIndex++;
	return runIndex % 2 === 1;
}
function golaNeedsChannelAbove(zones, i) {
	if (i <= 0) return false;
	return !isLowerOfSmallPair(zones, i);
}
function golaDrawerHasNoPull(zones, i) {
	if (i === 0) return false;
	const channelBelow = i + 1 < zones.length && golaNeedsChannelAbove(zones, i + 1);
	return !golaNeedsChannelAbove(zones, i) && !channelBelow;
}
function golaChannelGapMm(zones, i) {
	if (i === 0) return GOLA_CHANNEL_MM;
	return golaNeedsChannelAbove(zones, i) ? GOLA_CHANNEL_MM : 0;
}
var GOLA_SMALL_DRAWER_REDUCTION_MM = 15;
var isSmallDrawer = (z) => z?.type === "drawer" && z.h <= GOLA_SMALL_DRAWER_MAX_MM;
function golaFrontReductionMm(zones, i) {
	if (isSmallDrawer(zones[i])) return GOLA_SMALL_DRAWER_REDUCTION_MM;
	const base = golaChannelGapMm(zones, i) > 0 ? GOLA_FRONT_REDUCTION_MM : 3;
	return i > 0 && isSmallDrawer(zones[i - 1]) && !isLowerOfSmallPair(zones, i - 1) && golaNeedsChannelAbove(zones, i) ? base + GOLA_SMALL_DRAWER_REDUCTION_MM : base;
}
var DEFAULT_ZONE_PRESET_ID = {
	Drawers: "4_drawers",
	"2Drw+Door": "2_small_1_door"
};
function zonePresetSpec(c) {
	const sizes = cabinetDrawerSizes(c);
	return sizes ? {
		height: c.height,
		...sizes
	} : c.height;
}
function resolveZonePreset(c) {
	if (!["Drawers", "2Drw+Door"].includes(c.subtype)) return null;
	if (c.zonePreset && Array.isArray(c.zonePreset.zones) && c.zonePreset.zones.length > 0) return c.zonePreset;
	const presets = buildZonePresets(zonePresetSpec(c));
	return presets.find((p) => p.id === DEFAULT_ZONE_PRESET_ID[c.subtype]) || presets[0];
}
function chooseToeKickAndLegs(config, height) {
	const legH = legHeightFor({
		skirtingHeight: config.skirtingHeight,
		baseHeight: config.baseHeight ?? height
	});
	return {
		toeKickH: legH,
		legH,
		preset: config.heightStandardId || (legH === 150 ? "H720" : "H800")
	};
}
var isOpenBox = (c) => c?.subtype === "Open Shelf";
var hasBoxBoardBack = (c) => isOpenBox(c) || isGlassDoorCabinet(c) && c.openBoxMaterialSource === "front";
function panelFace(p) {
	if (isBackPanel(p)) return "back";
	if (p.faceMaterial === "front" || p.name.includes("Front panel")) return "front";
	return "carcass";
}
function openBoxPanels(W, H, D, faceMaterial) {
	const innerW = round2$3(W - 2 * T$2);
	const piece = (p) => ({
		thickness: T$2,
		faceMaterial,
		...p
	});
	return [
		piece({
			name: "Side panel",
			qty: 2,
			width: H,
			depth: D,
			edgeFront: true,
			notes: "Open box side"
		}),
		piece({
			name: "Top panel",
			qty: 1,
			width: innerW,
			depth: D,
			edgeFront: true,
			notes: "(W - 2T) × D, between sides"
		}),
		piece({
			name: "Bottom panel",
			qty: 1,
			width: innerW,
			depth: D,
			edgeFront: true,
			notes: "(W - 2T) × D, between sides"
		}),
		piece({
			name: "Back panel (box board)",
			qty: 1,
			width: innerW,
			depth: round2$3(H - 2 * T$2),
			notes: `(W - 2T) × (H - 2T), between sides and top/bottom, 18mm in from the rear, no groove`
		})
	];
}
function getEdgeBanding(partName, carcassColor, frontColor, carcassMat, frontMat, doorStyle) {
	const cc = carcassMat || carcassColor || "Carcass";
	const fc = frontMat || frontColor || "Front";
	const none = {
		T: "None",
		B: "None",
		L: "None",
		R: "None"
	};
	if (partName.includes("Back") || partName.includes("HDF")) return none;
	if (partName.includes("Door") || partName.includes("Front panel") || partName.includes("Drawer front") || partName === "Blind filler") return {
		T: fc,
		B: fc,
		L: fc,
		R: fc
	};
	if (partName === "Side panel") return doorStyle === "Push" ? {
		T: cc,
		B: cc,
		L: "None",
		R: fc
	} : {
		...none,
		R: fc
	};
	if ([
		"Top panel",
		"Bottom panel",
		"Fixed panel",
		"Front rail"
	].includes(partName)) return {
		...none,
		R: fc
	};
	if (partName === "Bottom rail") return {
		...none,
		R: cc
	};
	if (partName === "Blind stile") return {
		...none,
		R: fc,
		L: cc
	};
	if (partName === "Shelf (18mm)") return {
		T: cc,
		B: cc,
		L: cc,
		R: cc
	};
	if (partName.includes("Shelf") || partName.includes("Bottom")) return {
		...none,
		R: cc
	};
	if (partName.includes("Toe")) return {
		...none,
		T: cc
	};
	return none;
}
function panelEdgeBanding(p, carcassColor, frontColor, carcassMat, frontMat, doorStyle) {
	const cc = carcassMat || carcassColor || "Carcass";
	if (p.shelfLayer) return {
		T: "None",
		B: "None",
		L: "None",
		R: "None"
	};
	if (p.name === "Shelf (18mm)" && p.doubleShelf) {
		const band = `${p.faceMaterial === "front" ? frontMat || frontColor || "Front" : cc} · 42mm`;
		return {
			T: band,
			B: band,
			L: band,
			R: band
		};
	}
	if (p.edgeFront) {
		const box = p.faceMaterial === "front" ? frontMat || frontColor || "Front" : cc;
		const ends = p.endsBanded ? box : "None";
		return {
			T: ends,
			B: ends,
			L: "None",
			R: box
		};
	}
	if (p.name === "Shelf (18mm)" && p.faceMaterial === "front") {
		const fc = frontMat || frontColor || "Front";
		return {
			T: fc,
			B: fc,
			L: fc,
			R: fc
		};
	}
	const eb = p.behindGlass ? getEdgeBanding(p.name, carcassColor, carcassColor, carcassMat, carcassMat, doorStyle) : getEdgeBanding(p.name, carcassColor, frontColor, carcassMat, frontMat, doorStyle);
	return p.endsBanded ? {
		...eb,
		T: cc,
		B: cc
	} : eb;
}
function flatPieceEdgeBanding(c, frontMat) {
	if (![
		"Filler",
		"Side Panel",
		"Panel"
	].includes(c.subtype)) return {};
	const fc = frontMat || "Front";
	return {
		T: fc,
		B: fc,
		L: fc,
		R: fc
	};
}
function edgeBandingByMaterialMm(result, doorStyle, carcassMat = "Carcass", frontMat = "Front") {
	const totals = {};
	const add = (mat, mm) => {
		if (mat !== "None" && mm > 0) totals[mat] = (totals[mat] || 0) + mm;
	};
	result.panels.forEach((p) => {
		const eb = panelEdgeBanding(p, null, null, carcassMat, frontMat, doorStyle);
		add(eb.L, p.width * p.qty);
		add(eb.R, p.width * p.qty);
		add(eb.T, p.depth * p.qty);
		add(eb.B, p.depth * p.qty);
	});
	[...result.doors.filter((d) => !d.glassDoor), ...result.drawerFronts].forEach((d) => add(frontMat, 2 * (d.width + d.height)));
	return totals;
}
function calculateCabinet(config) {
	const W = Number(config.width);
	const H = Number(config.height);
	const D = Number(config.depth);
	const material = (config.material || "particleboard").toLowerCase();
	const isHoodCab = isHoodCabinet(config);
	const hoodSpec = isHoodCab ? hoodCabinetSpec(config) : null;
	const doorStyle = isHoodCab && config.doorStyle === "Gola" ? "Push" : config.doorStyle || "Handle";
	const requestedDoorCount = Number(config.doorCount || getDefaultDoorCount(W));
	const isOvenTower = config.subtype === "Oven Tower" || config.subtype === "Double Oven";
	const isNiche = config.subtype === APPLIANCE_NICHE;
	const isOvenMicro = isOvenMicroTower(config);
	const omt = isOvenMicro ? ovenMicroTowerSpec(config) : null;
	const openBox = isOpenBox(config);
	const boxBoardBack = hasBoxBoardBack(config);
	const woodShelfOpenBox = openBox && config.shelfMaterial === "wood";
	const shelves = openBox && !woodShelfOpenBox || isGlassDoorCabinet(config) ? 0 : Number(config.shelves ?? (isOvenMicro ? 1 : isOvenTower ? ovenTowerShelfTotal(config) : isLShape(config) ? 1 : config.cabinetType === "tall" && !isOvenTower ? 4 : 0));
	const drawerType = config.drawerType || "Wood Box";
	const drawerSystem = config.drawerSystem || "Local Bearing";
	const systemHasIntegratedBox = config.drawerBoxConstruction ? config.drawerBoxConstruction === "metal_sided" : /legrabox|tandembox|integrated/i.test(drawerSystem);
	const isDrawerCab = config.subtype === "Drawers" || config.subtype === "2Drw+Door";
	const cabinetType = config.cabinetType || config.category || "base";
	const { thickness: backT, materialCode: backMaterialCode, construction: companyConstruction } = resolveBackPanel();
	const backConstruction = (config.backConstruction ?? companyConstruction) === "groove" ? "groove" : "surface";
	const hasFloorBase = cabinetType === "base";
	const floorBase = hasFloorBase ? chooseToeKickAndLegs(config, H) : {
		toeKickH: 0,
		legH: 0,
		preset: cabinetType === "wall" ? "WALL" : "TALL"
	};
	const floating = !!config.floating && FLOATING_CATEGORIES.includes(cabinetType);
	const { toeKickH, legH, preset } = floating ? {
		...floorBase,
		toeKickH: 0,
		legH: 0
	} : floorBase;
	const bottomW = round2$3(W - 2 * T$2);
	const isWallGola = cabinetType === "wall" && doorStyle === "Gola" && !openBox;
	const carcassH = isWallGola ? round2$3(H - GOLA_CHANNEL_MM) : H;
	const isSink = [
		"Sink",
		"Single Sink",
		"Double Sink"
	].includes(config.subtype);
	const isHobOvenNoBack = config.subtype === "Hob + Oven";
	const hasBlindPanel = config.subtype === "Blind" && cabinetType !== "wall";
	const hasPantryFixedPanel = config.subtype === "Pantry" && cabinetType === "tall" && Number.isFinite(requestedDoorCount) && requestedDoorCount > 1;
	const isWallCab = cabinetType === "wall";
	const grooveCfg = config.backGroove || MACHINING_CONFIG.backGroove;
	const grooved = backConstruction === "groove" && !boxBoardBack && !isSink && !isHobOvenNoBack;
	const backGroove = grooved ? {
		width: round2$3(backT + grooveCfg.widthClearance),
		depth: grooveCfg.depth,
		setback: grooveCfg.setback,
		backInto: grooveCfg.depth - grooveCfg.backClearance
	} : null;
	const backInto = grooved ? backGroove.backInto : 0;
	const grooveFrontD = grooved ? round2$3(D - backGroove.setback - backGroove.width) : null;
	const bottomD = grooved ? D : round2$3(D - (isWallCab ? 18 + backT : 33));
	const bottomFormula = grooved ? "D, grooved for the back" : `(D - ${isWallCab ? 18 + backT : 33})`;
	const lLeg = isLShape(config) ? lShapeLeg({
		width: W,
		depth: D,
		legDepth: config.legDepth
	}) : null;
	const lNotchNote = lLeg != null ? ` — L-SHAPE: cut as a full rectangle, then CUT OUT the front corner notch ${round2$3(W - lLeg)} × ${round2$3(D - lLeg)}mm` : "";
	const panels = [];
	if (boxBoardBack) panels.push(...openBoxPanels(W, carcassH, D, config.openBoxMaterialSource === "front" ? "front" : "carcass"));
	else {
		panels.push({
			name: "Side panel",
			qty: 2,
			width: carcassH,
			depth: lLeg != null ? lLeg : D,
			thickness: T$2,
			notes: isWallGola ? `Vertical sides (H - ${GOLA_CHANNEL_MM}, Gola finger pull)` : lLeg != null ? `End panels of each arm (H × legDepth)` : "Vertical sides"
		});
		if (isHoodCab) panels.push({
			name: "Fixed panel",
			qty: 1,
			width: bottomW,
			depth: grooved ? grooveFrontD : bottomD,
			thickness: T$2,
			notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, hood shelf ${hoodSpec.shelfZ}mm up: the hood mounts under it, duct hole cut to the hood`
		});
		else panels.push({
			name: "Bottom panel",
			qty: 1,
			width: bottomW,
			depth: bottomD,
			thickness: T$2,
			notes: `(W - 2T) × ${bottomFormula}${lNotchNote}`
		});
		const usesTopPanel = cabinetType === "wall" || cabinetType === "tall";
		if (usesTopPanel) {
			panels.push({
				name: "Top panel",
				qty: 1,
				width: bottomW,
				depth: bottomD,
				thickness: T$2,
				notes: `(W - 2T) × ${bottomFormula}, same as bottom panel`
			});
			if (hasPantryFixedPanel) panels.push({
				name: "Fixed panel",
				qty: 1,
				width: bottomW,
				depth: grooved ? grooveFrontD : bottomD,
				thickness: T$2,
				notes: grooved ? `(W - 2T) × (D - ${backGroove.setback} - ${backGroove.width}), behind the door joint, stops at the back groove` : `(W - 2T) × ${bottomFormula}, behind the door joint`
			});
		} else {
			const railW = bottomW;
			panels.push({
				name: "Front rail",
				qty: 1,
				width: railW,
				depth: 100,
				thickness: T$2,
				notes: lLeg != null ? "Front rail (arm 1)" : "Front rail"
			});
			panels.push({
				name: "Back rail",
				qty: 1,
				width: railW,
				depth: 100,
				thickness: T$2,
				notes: lLeg != null ? "Back rail (arm 1)" : "Back rail"
			});
			if (lLeg != null) {
				const railWArm2 = round2$3(D - 2 * T$2);
				panels.push({
					name: "Front rail",
					qty: 1,
					width: railWArm2,
					depth: 100,
					thickness: T$2,
					notes: "Front rail (arm 2)"
				});
				panels.push({
					name: "Back rail",
					qty: 1,
					width: railWArm2,
					depth: 100,
					thickness: T$2,
					notes: "Back rail (arm 2)"
				});
			}
		}
		if (isSink) panels.push({
			name: "Bottom rail",
			qty: 1,
			width: bottomW,
			depth: 100,
			thickness: T$2,
			notes: "Sink rail at back of bottom panel"
		});
		else if (!isHobOvenNoBack) {
			const backW = grooved ? round2$3(bottomW + 2 * backInto) : round2$3(bottomW + 16);
			const backH = !grooved ? round2$3(carcassH - 2) : isHoodCab ? round2$3(carcassH - T$2 + backInto) : usesTopPanel ? round2$3(carcassH - 2 * T$2 + 2 * backInto) : round2$3(carcassH - T$2 + backInto);
			panels.push({
				name: "Back panel (HDF)",
				qty: 1,
				width: backW,
				depth: backH,
				thickness: backT,
				kind: "hdf_back",
				materialCode: backMaterialCode,
				notes: grooved ? `${backT}mm HDF, in a ${backGroove.width}×${backGroove.depth} groove` : lLeg != null ? `${backT}mm HDF (arm 1, against wall 1)` : `${backT}mm HDF`
			});
			if (lLeg != null) {
				const backWArm2 = grooved ? round2$3(D - 2 * T$2 + 2 * backInto) : round2$3(D - 2 * T$2 + 16);
				panels.push({
					name: "Back panel (HDF)",
					qty: 1,
					width: backWArm2,
					depth: backH,
					thickness: backT,
					kind: "hdf_back",
					materialCode: backMaterialCode,
					notes: `${backT}mm HDF (arm 2, against wall 2)`
				});
			}
		}
		if (hasBlindPanel) {
			const blindH = doorStyle === "Gola" && cabinetType !== "tall" ? round2$3(H - 85) : round2$3(H - 2 * T$2);
			panels.push({
				name: "Blind panel",
				qty: 1,
				width: round2$3(blindPanelWidth(config) - 2 * T$2),
				depth: blindH,
				thickness: T$2,
				notes: `Closes the blind section on the ${blindSideOf(config).toUpperCase()}, no edge banding`
			});
			panels.push({
				name: "Blind stile",
				qty: 2,
				width: blindH,
				depth: BLIND_STILE_DEPTH,
				thickness: T$2,
				notes: "Doubled, at the door end of the blind panel; door hinges mount on it"
			});
		}
	}
	if (isOvenMicro) {
		const fixedD = grooved ? grooveFrontD : bottomD;
		panels.push({
			name: "Fixed panel",
			qty: 3,
			width: bottomW,
			depth: fixedD,
			thickness: T$2,
			notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, tops at ${omt.fixedPanelTops.join(" / ")}mm: under the oven, under and over the microwave`
		});
		if (omt.hasSides && omt.sideMode === "doors") panels.push({
			name: "Partition",
			qty: 2,
			width: omt.microClearH,
			depth: round2$3(fixedD - 10),
			thickness: T$2,
			notes: `Between the microwave fixed panels, ${omt.microW}mm apart inside, screwed through the fixed panels above and below`
		});
		else if (omt.hasSides) panels.push({
			name: "Front panel (microwave filler)",
			qty: 2,
			width: round2$3(omt.sideW - 3),
			depth: round2$3(omt.microH - 3),
			thickness: T$2,
			faceMaterial: "front",
			notes: `Fixed filler each side of the ${omt.microW}mm microwave`
		});
	}
	if (isOvenTower) {
		const zs = ovenTowerFixedPanelZs(config);
		panels.push({
			name: "Fixed panel",
			qty: zs.length,
			width: bottomW,
			depth: grooved ? grooveFrontD : bottomD,
			thickness: T$2,
			notes: `(W - 2T) × ${grooved ? `(D - ${backGroove.setback} - ${backGroove.width})` : bottomFormula}, under and over the oven${zs.length > 2 ? "s" : ""}, undersides at ${zs.join(" / ")}mm`
		});
	}
	if (config.subtype === "Hob + Oven" && hobOvenFrontH({
		height: H,
		doorStyle
	}) > 0) panels.push({
		name: "Front panel (under oven)",
		qty: 1,
		width: round2$3(W - 3),
		depth: hobOvenFrontH({
			height: H,
			doorStyle
		}),
		thickness: T$2,
		faceMaterial: "front",
		notes: "Fixed front under the 595mm oven"
	});
	const shelfW = round2$3(bottomW - 1);
	const shelfD = round2$3((grooved ? grooveFrontD - grooveCfg.shelfClearance : bottomD - 10) - (hasBlindPanel ? BLIND_STILE_DEPTH : 0));
	if (shelves > 0 && woodShelfOpenBox) {
		const doubleShelf = !!config.shelfDouble;
		const shelfFace = config.openBoxMaterialSource === "front" ? "front" : "carcass";
		const openShelfD = round2$3(D - 18 - T$2 - 10);
		panels.push({
			name: "Shelf (18mm)",
			qty: shelves,
			width: shelfW,
			depth: openShelfD,
			thickness: T$2,
			faceMaterial: shelfFace,
			doubleShelf,
			notes: doubleShelf ? `Per shelf, top layer of a ${2 * T$2}mm double shelf, glued onto its ${SHELF_LAYER}, banded all round with 42mm band` : "Per shelf, open box board, banded all round"
		});
		if (doubleShelf) panels.push({
			name: SHELF_LAYER,
			qty: shelves,
			width: shelfW,
			depth: openShelfD,
			thickness: T$2,
			faceMaterial: shelfFace,
			shelfLayer: true,
			notes: `Per shelf, bottom layer glued under the shelf (${2 * T$2}mm total), no banding`
		});
	} else if (shelves > 0) panels.push({
		name: "Shelf (18mm)",
		qty: shelves,
		width: shelfW,
		depth: shelfD,
		thickness: T$2,
		notes: `Per shelf${lNotchNote}`
	});
	const golaDoorHeight = isWallGola ? round2$3(H - 3) : round2$3(H - GOLA_FRONT_REDUCTION_MM);
	const fullDoorHeight = round2$3(H - 3);
	const isBlind = config.subtype === "Blind";
	const isHobOven = config.subtype === "Hob + Oven";
	const oneDoorWidth = isBlind ? round2$3(W - blindPanelWidth(config) - 3) : round2$3(W - 3);
	const splitDoorWidth = (n) => round2$3(W / n - 3);
	const twoDoorWidthEach = splitDoorWidth(2);
	const defaultDoorCount = getDefaultDoorCount(W);
	const doorCount = isLShape(config) ? 2 : isBlind ? 1 : isHobOven || openBox ? 0 : Number.isFinite(requestedDoorCount) ? requestedDoorCount : defaultDoorCount;
	const isTallSplit = !isOvenTower && !isOvenMicro && !isNiche && config.cabinetType === "tall" && doorCount > 1;
	const columnCount = isTallSplit ? Math.max(1, Math.round(doorCount / 2)) : doorCount;
	const doors = [];
	const doorWidths = [];
	const lift = !isHoodCab && !isNiche && !openBox ? liftEntry({
		category: cabinetType,
		accessories: config.accessories
	}) : null;
	const pullOut = !isDrawerCab && !isHobOven && !openBox && !isBlind ? pullOutEntry({
		category: cabinetType,
		subtype: config.subtype,
		accessories: config.accessories
	}) : null;
	const pullFront = pullOut && pullOutMount(pullOut) === "front";
	if (isLShape(config)) doorWidths.push(...lShapeDoorWidths({
		width: W,
		depth: D,
		legDepth: config.legDepth
	}, T$2));
	else if (columnCount === 1) doorWidths.push(oneDoorWidth);
	else if (columnCount === 2) doorWidths.push(twoDoorWidthEach, twoDoorWidthEach);
	else {
		const each = splitDoorWidth(columnCount);
		for (let i = 0; i < columnCount; i++) doorWidths.push(each);
	}
	if (isOvenTower) {
		const isDouble = config.subtype === "Double Oven";
		const ovenCavityH = 595;
		const baseH = isDouble ? 450 : Number(config.baseHeight) || 800;
		const ovenTop = baseH + ovenCavityH * (isDouble ? 2 : 1);
		const label = isDouble ? "ovens" : "oven";
		const lowerH = round2$3(baseH - 3);
		const upperH = round2$3(H - ovenTop - 3);
		const ovenCols = Math.max(1, Math.round(doorCount / 2));
		const ovenDoorW = ovenCols === 1 ? round2$3(W - 3) : splitDoorWidth(ovenCols);
		[[lowerH, "below"], [upperH, "above"]].forEach(([h, where]) => {
			for (let i = 0; i < ovenCols; i++) doors.push({
				width: ovenDoorW,
				height: h,
				style: doorStyle,
				hinges: getHingeCount(h),
				handle: doorStyle === "Handle",
				tipOn: doorStyle === "Push",
				notes: `Door ${where} ${label}`
			});
		});
	} else if (isOvenMicro) {
		const upperDoorH = round2$3(omt.upperH - 3);
		[0, 1].forEach(() => {
			doors.push({
				width: splitDoorWidth(2),
				height: upperDoorH,
				style: doorStyle,
				hinges: getHingeCount(upperDoorH),
				handle: doorStyle === "Handle",
				tipOn: doorStyle === "Push",
				notes: "Door above microwave"
			});
		});
		if (omt.hasSides && omt.sideMode === "doors") {
			const sideDoorH = round2$3(omt.microH - 3);
			[0, 1].forEach(() => {
				doors.push({
					width: round2$3(omt.sideW - 3),
					height: sideDoorH,
					style: "Push",
					hinges: getHingeCount(sideDoorH),
					handle: false,
					tipOn: true,
					notes: "Small push-to-open door beside microwave"
				});
			});
		}
	} else if (isNiche) {
		const { lower, upper, opening } = nicheDoorHeights(config);
		[[lower, "Door below"], [upper, "Door above"]].forEach(([h, where]) => {
			doors.push({
				width: round2$3(W - 3),
				height: h,
				style: doorStyle,
				hinges: getHingeCount(h),
				handle: doorStyle === "Handle",
				tipOn: doorStyle === "Push",
				notes: `${where} ${opening}mm appliance opening`
			});
		});
	} else if (isHoodCab) doorWidths.forEach((dw) => {
		doors.push({
			width: round2$3(dw),
			height: hoodSpec.doorH,
			style: doorStyle,
			hinges: getHingeCount(hoodSpec.doorH),
			handle: doorStyle === "Handle",
			tipOn: doorStyle === "Push",
			notes: `Door above the built-in hood (${hoodSpec.frontH}mm hood front)`
		});
	});
	else if (isDrawerCab) {} else if (isTallSplit) {
		const bh = cabinetBaseHeight(config);
		const lowerH = round2$3(bh - GOLA_FRONT_REDUCTION_MM);
		const upperH = round2$3(H - bh - 3);
		doorWidths.forEach((dw) => {
			doors.push({
				width: round2$3(dw),
				height: lowerH,
				style: doorStyle,
				hinges: getHingeCount(lowerH),
				handle: doorStyle === "Handle",
				tipOn: doorStyle === "Push",
				notes: "Tall lower door (aligns with base run)"
			});
			doors.push({
				width: round2$3(dw),
				height: upperH,
				style: doorStyle,
				hinges: getHingeCount(upperH),
				handle: doorStyle === "Handle",
				tipOn: doorStyle === "Push",
				notes: "Tall upper door"
			});
		});
	} else if (pullFront) {
		const frontH = doorStyle === "Gola" ? golaDoorHeight : fullDoorHeight;
		doors.push({
			width: round2$3(W - 3),
			height: round2$3(frontH),
			style: doorStyle,
			hinges: 0,
			handle: doorStyle === "Handle",
			tipOn: doorStyle === "Push",
			notes: `Pull-out front (${pullOut.spec.name})`
		});
	} else if (lift) {
		const frontH = doorStyle === "Gola" ? golaDoorHeight : fullDoorHeight;
		const pull = {
			handle: doorStyle === "Handle",
			tipOn: doorStyle === "Push"
		};
		if (liftIsBiFold(lift)) {
			const { upper, lower } = biFoldHeights(frontH, liftSplit(lift));
			doors.push({
				width: oneDoorWidth,
				height: upper,
				style: doorStyle,
				hinges: 0,
				handle: false,
				tipOn: false,
				notes: "Bi-fold upper front"
			});
			doors.push({
				width: oneDoorWidth,
				height: lower,
				style: doorStyle,
				hinges: 0,
				...pull,
				notes: "Bi-fold lower front"
			});
		} else doors.push({
			width: oneDoorWidth,
			height: round2$3(frontH),
			style: doorStyle,
			hinges: 0,
			...pull,
			notes: `Lift-up front (${lift.spec.name})`
		});
	} else doorWidths.forEach((dw) => {
		const doorH = config.cabinetType === "tall" ? round2$3(H - 3) : doorStyle === "Gola" ? golaDoorHeight : fullDoorHeight;
		const hinges = getHingeCount(doorH);
		doors.push({
			width: round2$3(dw),
			height: round2$3(doorH),
			style: doorStyle,
			hinges,
			handle: doorStyle === "Handle",
			tipOn: doorStyle === "Push",
			notes: doorStyle === "Gola" ? "Gola style" : ""
		});
	});
	const drawerFronts = [];
	if (isDrawerCab) {
		const zonePreset = config.zonePreset && Array.isArray(config.zonePreset.zones) && config.zonePreset.zones.length > 0 ? config.zonePreset : { zones: [{
			type: "drawer",
			h: H
		}] };
		const zoneList = zonePreset.zones;
		const smallZoneH = config.drawerSmall > 0 ? config.drawerSmall : H >= 780 ? 200 : 180;
		zoneList.forEach((zone, zoneIdx) => {
			const zoneReduction = doorStyle === "Gola" ? golaFrontReductionMm(zoneList, zoneIdx) : 3;
			if (zone.type === "door") {
				const widths = zonePreset.doorCount === 2 ? [twoDoorWidthEach, twoDoorWidthEach] : [oneDoorWidth];
				const dh = round2$3(zone.h - zoneReduction);
				widths.forEach((dw) => {
					doors.push({
						width: round2$3(dw),
						height: dh,
						style: doorStyle,
						hinges: getHingeCount(dh),
						handle: doorStyle === "Handle",
						tipOn: doorStyle === "Push",
						notes: "Interior layout door"
					});
				});
			} else {
				const tipOnGola = doorStyle === "Gola" && golaDrawerHasNoPull(zoneList, zoneIdx);
				const runnerSize = systemHasIntegratedBox ? zone.h <= smallZoneH ? "M" : "C" : void 0;
				drawerFronts.push({
					width: round2$3(W - 3),
					height: round2$3(zone.h - zoneReduction),
					style: doorStyle,
					runnerSize,
					opening: doorStyle === "Gola" ? tipOnGola ? "TIP-ON" : "channel" : doorStyle,
					tipOn: doorStyle === "Push" ? true : doorStyle === "Gola" && tipOnGola,
					notes: doorStyle === "Gola" ? tipOnGola ? "No channel to pull from: push-to-open (TIP-ON)" : "Gola channel access" : runnerSize ? `LEGRABOX ${runnerSize}` : ""
				});
			}
		});
	}
	if (isOvenMicro) {
		const frontH = round2$3(omt.drawerH - 3);
		const runnerSize = systemHasIntegratedBox ? frontH <= 200 ? "M" : "C" : void 0;
		const tipOn = doorStyle === "Push" || doorStyle === "Gola";
		drawerFronts.push({
			width: round2$3(W - 3),
			height: frontH,
			style: doorStyle,
			runnerSize,
			opening: tipOn ? "TIP-ON" : doorStyle,
			tipOn,
			notes: `Drawer under the oven grille${runnerSize ? `, LEGRABOX ${runnerSize}` : ""}`
		});
	}
	if (isGlassDoorCabinet(config)) doors.forEach((d) => {
		d.glassDoor = true;
		d.notes = "Aluminium glass door";
	});
	const drawerCount = drawerFronts.length;
	const zonesForGola = config.zonePreset?.zones || [];
	const numGolaChannels = isDrawerCab ? zonesForGola.reduce((n, _, i) => n + (golaNeedsChannelAbove(zonesForGola, i) ? 1 : 0), 0) : config.cabinetType === "tall" ? 1 : drawerCount > 0 ? 1 : 0;
	const golaProfiles = doorStyle === "Gola" && !isOvenTower && !isOvenMicro && !isNiche && !openBox ? {
		L_meters: config.cabinetType === "tall" || isWallGola ? 0 : round2$3(W / 1e3 * 100) / 100,
		C_meters: round2$3(numGolaChannels * W / 1e3 * 100) / 100
	} : null;
	const hardware = {};
	hardware.legs = floating || isWallCab || hasFloorBase && (config.elevation ?? 0) > legH ? 0 : 4;
	if (floating) {
		const hang = hangingHardware(W, cabinetType);
		hardware.hanging_rail_m = hang.rail_m;
		hardware.hanging_brackets = hang.brackets;
	}
	hardware.confirmats = isSink && !boxBoardBack ? 12 : 10;
	if (hasBlindPanel) hardware.confirmats += 16;
	if (hasPantryFixedPanel) hardware.confirmats += 4;
	if (isOvenTower) hardware.confirmats += ovenTowerFixedPanelZs(config).length * 2 * confirmatCount(grooved ? grooveFrontD : bottomD);
	if (isOvenMicro) {
		const fixedD = grooved ? grooveFrontD : bottomD;
		hardware.confirmats += 6 * confirmatCount(fixedD) + (omt.hasSides && omt.sideMode === "doors" ? 4 * confirmatCount(round2$3(fixedD - 10)) : 0);
		hardware.vent_grilles = 1;
		hardware.vent_grille_spec = `${round2$3(W - 3)} × ${omt.grillH}mm`;
	}
	hardware.cabinet_hangers = cabinetType === "wall" ? 2 : 0;
	hardware.dowels = 10;
	hardware.back_screws = boxBoardBack || isSink || isHobOvenNoBack ? 0 : Math.ceil((W - 2 * T$2) / 100) * 2;
	hardware.shelf_pins = shelves * 4;
	hardware.handles = doors.filter((d) => d.handle).length + (doorStyle === "Handle" ? drawerCount : 0);
	const numTipOn = doors.filter((d) => d.tipOn).length + drawerFronts.filter((d) => d.tipOn).length;
	if (drawerCount > 0) {
		hardware.drawer_runner_sets = drawerCount;
		hardware.drawer_system = drawerSystem;
		if (systemHasIntegratedBox) hardware.runner_sizes = {
			M: drawerFronts.filter((d) => d.runnerSize === "M").length,
			C: drawerFronts.filter((d) => d.runnerSize === "C").length
		};
	}
	hardware.tip_on = numTipOn;
	if (accessoriesReplaceHinges(config)) doors.forEach((d) => {
		d.hinges = 0;
	});
	hardware.hinges = doors.reduce((acc, d) => acc + d.hinges, 0);
	hardware.confirmat_spec = CONFIRMAT;
	hardware.edge_banding_spec = EDGE_BANDING;
	let drawerBox = null;
	if (drawerCount > 0) if (!systemHasIntegratedBox && drawerType.toLowerCase().includes("wood")) {
		const { box: boxMat, bottom: bottomMat } = resolveDrawerMaterials();
		const t = boxMat.thickness, b = bottomMat.thickness;
		const boxW = round2$3(W - 2 * T$2 - 2 * drawerRunnerClearance(config));
		const boxD = round2$3(D - 30 - 50);
		drawerBox = {
			type: "Wood Box",
			system: drawerSystem,
			count: drawerCount,
			parts_per_drawer: [
				{
					name: `Drawer side (${t}mm)`,
					role: "side",
					thickness: t,
					qty: 2,
					width: boxD,
					depth: 120
				},
				{
					name: `Drawer back/front (${t}mm)`,
					role: "frontback",
					thickness: t,
					qty: 2,
					width: round2$3(boxW - 2 * t),
					depth: 120
				},
				{
					name: `Drawer base (${b}mm HDF)`,
					role: "bottom",
					thickness: b,
					qty: 1,
					width: boxW,
					depth: boxD
				}
			],
			side_thickness: t,
			back_thickness: t,
			base_thickness: b,
			false_front_thickness: 18,
			false_front_clearance_top: -3,
			false_front_clearance_bottom: -3
		};
	} else {
		const bottom = drawerBottomSpec(config);
		const intBoxW = round2$3(W - 2 * T$2 - bottom.widthDeduction);
		const intBoxD = round2$3(D - bottom.depthDeduction);
		drawerBox = {
			type: drawerType,
			system: drawerSystem,
			count: drawerCount,
			integrated_front: true,
			parts_per_drawer: [{
				name: "Drawer bottom panel (8mm HDF)",
				role: "bottom",
				thickness: bottom.thickness,
				qty: 1,
				width: intBoxW,
				depth: intBoxD
			}],
			base_thickness: bottom.thickness,
			note: `Integrated box system (${drawerSystem}) — sides/back supplied by the runner set, bottom panel shop-cut`
		};
	}
	const edgeBanding = {
		specification: EDGE_BANDING,
		rules: {}
	};
	if (material.includes("plywood")) edgeBanding.rules.carcass = "front edges only";
	else edgeBanding.rules.carcass = "all exposed edges";
	edgeBanding.rules.door_front = "banded in front color";
	edgeBanding.rules.carcass_exposed = "banded in carcass color";
	const totalHinges = hardware.hinges;
	if (isBlind && doors.length > 0) panels.push({
		name: "Blind filler",
		qty: 1,
		width: doors[0].height,
		depth: 150,
		thickness: T$2,
		faceMaterial: "front",
		notes: `150mm fascia on the ${blindSideOf(config).toUpperCase()} of the door (blind side), door height`
	});
	const summary = {
		width: W,
		height: H,
		depth: D,
		material,
		doorStyle,
		doorCount: doors.length,
		shelves,
		toeKickH,
		legH,
		totalPanels: panels.reduce((s, p) => s + (p.qty || 0), 0),
		totalDoors: doors.length,
		totalHinges,
		hardware
	};
	panels.forEach((p) => {
		if (isWallCab && p.name === "Side panel") p.endsBanded = true;
		if (isGlassDoorCabinet(config) && panelFace(p) === "carcass") p.behindGlass = true;
	});
	const panelsDetailed = panels.map((p) => ({
		...p,
		width: round2$3(p.width),
		depth: round2$3(p.depth),
		thickness: p.thickness
	}));
	return {
		constants: {
			T: T$2,
			BACK_T: backT,
			CONFIRMAT,
			EDGE_BANDING
		},
		backConstruction,
		backGroove,
		panels: panelsDetailed,
		hardware,
		edgeBanding,
		doors,
		drawerFronts,
		golaProfiles,
		drawerBox,
		summary
	};
}
//#endregion
//#region src/features/kitchen_planner/engineFlags.js
function applyEngineFlags(flags = {}) {
	setCompanyBackPanel({
		thickness: flags.back_panel_thickness_mm,
		materialCode: flags.back_panel_material_sku,
		construction: flags.back_construction
	});
	setCompanyGlass({
		thickness: flags.glass_shelf_thickness_mm,
		materialCode: flags.glass_shelf_material_sku
	});
	setCompanyGlassDoor({ materialCode: flags.glass_door_material_sku });
	setCompanyDrawerMaterials({
		boxMaterialCode: flags.drawer_box_material_sku,
		boxThickness: flags.drawer_box_thickness_mm,
		bottomMaterialCode: flags.drawer_bottom_material_sku,
		bottomThickness: flags.drawer_bottom_thickness_mm
	});
}
//#endregion
//#region src/features/quick_order/sizeLimits.js
var SIZE_LIMITS = {
	base: {
		width: [100, 1500],
		height: [300, 1e3],
		depth: [250, 800]
	},
	wall: {
		width: [100, 1500],
		height: [150, 1500],
		depth: [150, 600]
	},
	tall: {
		width: [200, 1500],
		height: [1200, 2800],
		depth: [250, 800]
	},
	corner: {
		width: [600, 1600],
		height: [150, 2800],
		depth: [250, 1200]
	},
	vanity: {
		width: [200, 1500],
		height: [300, 1e3],
		depth: [250, 700]
	},
	"Side Panel": {
		width: [10, 60],
		height: [100, 2800],
		depth: [100, 1200]
	},
	Panel: {
		width: [10, 60],
		height: [100, 2800],
		depth: [100, 1200]
	},
	"Top Panel": {
		width: [100, 3e3],
		height: [10, 60],
		depth: [100, 1200]
	},
	Filler: {
		width: [10, 600],
		height: [100, 2800],
		depth: [20, 1200]
	},
	Shelf: {
		width: [100, 2500],
		height: [10, 80],
		depth: [100, 800]
	},
	"Toe Kick": {
		width: [100, 3e3],
		height: [50, 250],
		depth: [10, 200]
	},
	appliance: {
		width: [300, 1500],
		height: [300, 2500],
		depth: [300, 1e3]
	}
};
var QTY_LIMITS = [1, 500];
function sizeRange(line, dim) {
	const sub = line?.subtype || "";
	return (SIZE_LIMITS[sub] || (sub.startsWith("Freestanding") ? SIZE_LIMITS.appliance : SIZE_LIMITS[line?.category]))?.[dim] || null;
}
//#endregion
//#region src/features/kitchen_planner/partNamesAr.js
var PART_NAMES_AR = {
	"Side panel": "جانب",
	"Top panel": "سقف",
	"Bottom panel": "قاعدة",
	"Fixed panel": "لوح ثابت",
	"Partition": "قاطع",
	"Front panel (under oven)": "واجهة تحت الفرن",
	"Front panel (microwave filler)": "سدة جانب المايكرويف",
	"Front rail": "عارضة أمامية",
	"Back rail": "عارضة خلفية",
	"Bottom rail": "عارضة سفلية",
	"Back panel (HDF)": "ظهر (HDF)",
	"Back panel (box board)": "ظهر (من لوح الهيكل)",
	"Blind panel": "لوح العمى",
	"Blind stile": "قائم العمى",
	"Blind filler": "سدة جزء الميت",
	"Shelf (18mm)": "رف (18مم)",
	"Shelf layer (18mm)": "طبقة رف سفلية (18مم)",
	"Drawer side (12mm)": "جانب درج (12مم)",
	"Drawer back/front (12mm)": "ظهر/وجه علبة الدرج (12مم)",
	"Drawer base (8mm HDF)": "قاعدة درج (HDF 8مم)",
	"Drawer bottom panel (8mm HDF)": "قاعدة درج (HDF 8مم)",
	"Door": "باب",
	"Door/Front": "باب/واجهة",
	"Drawer Front": "وجه درج",
	"Drawer front": "وجه درج",
	"Aluminium Glass Door (supplier)": "باب ألمنيوم وزجاج (من المورد)",
	"Filler Fixing Cleat": "قطعة تثبيت السدة",
	"Filler": "سدة",
	"Panel": "لوح",
	"Side Panel": "لوح جانبي",
	"Top Panel": "لوح علوي",
	"Toe Kick": "بانيل",
	"Shelf": "رف",
	"Open Shelf": "رف مفتوح",
	"Piece": "قطعة"
};
function partNameAr(name) {
	if (typeof name !== "string") return "";
	if (PART_NAMES_AR[name]) return PART_NAMES_AR[name];
	const glass = name.match(/^Glass Shelf \((.+)mm Tempered\)$/);
	if (glass) return `رف زجاج (${glass[1]}مم مقسّى)`;
	let m;
	if (m = name.match(/^Drawer side \((\d+(?:\.\d+)?)mm\)$/)) return `جانب درج (${m[1]}مم)`;
	if (m = name.match(/^Drawer back\/front \((\d+(?:\.\d+)?)mm\)$/)) return `ظهر/وجه علبة الدرج (${m[1]}مم)`;
	if (m = name.match(/^Drawer (?:base|bottom panel) \((\d+(?:\.\d+)?)mm HDF\)$/)) return `قاعدة درج (HDF ${m[1]}مم)`;
	return "";
}
function bilingualPartName(name) {
	const ar = partNameAr(name);
	return ar ? `${name} / ${ar}` : name;
}
//#endregion
//#region src/features/kitchen_planner/machining/parts.js
var T$1 = 18;
var r2$4 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
var FRAMES = {
	sideLeft: (b) => ({
		origin: [
			b.x1,
			b.y0,
			b.z1
		],
		xAxis: [
			0,
			0,
			-1
		],
		yAxis: [
			0,
			1,
			0
		],
		zAxis: [
			-1,
			0,
			0
		]
	}),
	sideRight: (b) => ({
		origin: [
			b.x0,
			b.y0,
			b.z0
		],
		xAxis: [
			0,
			0,
			1
		],
		yAxis: [
			0,
			1,
			0
		],
		zAxis: [
			1,
			0,
			0
		]
	}),
	horizUp: (b) => ({
		origin: [
			b.x0,
			b.y0,
			b.z1
		],
		xAxis: [
			1,
			0,
			0
		],
		yAxis: [
			0,
			1,
			0
		],
		zAxis: [
			0,
			0,
			-1
		]
	}),
	horizDown: (b) => ({
		origin: [
			b.x1,
			b.y0,
			b.z0
		],
		xAxis: [
			-1,
			0,
			0
		],
		yAxis: [
			0,
			1,
			0
		],
		zAxis: [
			0,
			0,
			1
		]
	}),
	upright: (b) => ({
		origin: [
			b.x0,
			b.y0,
			b.z0
		],
		xAxis: [
			1,
			0,
			0
		],
		yAxis: [
			0,
			0,
			1
		],
		zAxis: [
			0,
			1,
			0
		]
	})
};
function sizeFor(kind, b) {
	const dx = r2$4(b.x1 - b.x0), dy = r2$4(b.y1 - b.y0), dz = r2$4(b.z1 - b.z0);
	if (kind === "sideLeft" || kind === "sideRight") return {
		length: dz,
		width: dy,
		thickness: dx
	};
	if (kind === "upright") return {
		length: dx,
		width: dz,
		thickness: dy
	};
	return {
		length: dx,
		width: dy,
		thickness: dz
	};
}
function placed(id, source, kind, box, visibleFace, extra = {}) {
	return {
		id,
		source,
		...sizeFor(kind, box),
		visibleFace,
		frame: FRAMES[kind](box),
		box,
		machining_ops: [],
		...extra
	};
}
function loose(id, source, length, width, thickness, visibleFace, extra = {}) {
	return {
		id,
		source,
		length,
		width,
		thickness,
		visibleFace,
		frame: null,
		machining_ops: [],
		...extra
	};
}
function shelfPlannedHeights(n, carcassH, shelfHeights) {
	if (Array.isArray(shelfHeights) && shelfHeights.length >= n) return shelfHeights.slice(0, n).map(r2$4);
	const usable = carcassH - 2 * T$1;
	return Array.from({ length: n }, (_, i) => r2$4(T$1 + usable * (i + 1) / (n + 1) - T$1 / 2));
}
function doorHingeSides(doors, config) {
	if (config.subtype === "Blind") return doors.map(() => config.blindSide === "right" ? "right" : "left");
	const single = config.hingeSide === "right" ? "right" : "left";
	if (doors.length === 0) return [];
	const columns = Math.max(1, Math.round(Number(config.width) / (doors[0].width + 3)));
	if (columns === 1) return doors.map(() => single);
	const tallSplit = doors.length === 2 * columns && doors.every((d, i) => i % 2 === 0 || d.width === doors[i - 1].width && d.height !== doors[i - 1].height);
	return doors.map((_, i) => (tallSplit ? Math.floor(i / 2) : i) % 2 === 0 ? "left" : "right");
}
function buildParts(result, config, layout) {
	const W = Number(config.width);
	const D = Number(config.depth);
	const { carcassH } = layout;
	const parts = [];
	const between = {
		x0: T$1,
		x1: r2$4(W - T$1)
	};
	let shelfIdx = 0;
	const shelfCount = result.panels.filter((p) => p.name === "Shelf (18mm)").reduce((n, p) => n + p.qty, 0);
	const shelfZs = layout.omt && !(Array.isArray(config.shelfHeights) && config.shelfHeights.length >= shelfCount) ? Array.from({ length: shelfCount }, (_, i) => r2$4(layout.omt.microTop + layout.omt.upperClearH * (i + 1) / (shelfCount + 1) - T$1 / 2)) : shelfPlannedHeights(shelfCount, carcassH, config.shelfHeights);
	result.panels.forEach((p) => {
		const th = p.thickness ?? T$1;
		switch (p.name) {
			case "Side panel":
				parts.push(placed("side-left", p.name, "sideLeft", {
					x0: 0,
					x1: th,
					y0: 0,
					y1: p.depth,
					z0: 0,
					z1: p.width
				}, "BOTTOM", { side: "left" }));
				parts.push(placed("side-right", p.name, "sideRight", {
					x0: r2$4(W - th),
					x1: W,
					y0: 0,
					y1: p.depth,
					z0: 0,
					z1: p.width
				}, "BOTTOM", { side: "right" }));
				break;
			case "Bottom panel":
				parts.push(placed("bottom", p.name, "horizUp", {
					...between,
					y0: 0,
					y1: p.depth,
					z0: 0,
					z1: th
				}, "TOP", { joinsSides: true }));
				break;
			case "Top panel":
				parts.push(placed("top", p.name, "horizDown", {
					...between,
					y0: 0,
					y1: p.depth,
					z0: r2$4(carcassH - th),
					z1: carcassH
				}, "TOP", { joinsSides: true }));
				break;
			case "Fixed panel":
				for (let i = 0; i < p.qty; i++) {
					const z0 = layout.fixedPanelZs?.[i] ?? layout.fixedPanelZ;
					parts.push(placed(p.qty > 1 ? `fixed-panel-${i + 1}` : "fixed-panel", p.name, "horizUp", {
						...between,
						y0: 0,
						y1: p.depth,
						z0: r2$4(z0),
						z1: r2$4(z0 + th)
					}, "TOP", { joinsSides: true }));
				}
				break;
			case "Partition":
				if (layout.omt) {
					const z0 = r2$4(layout.omt.microBottom + T$1);
					const z1 = r2$4(z0 + p.width);
					const inner = [r2$4((W - layout.omt.microW) / 2), r2$4((W + layout.omt.microW) / 2)];
					parts.push(placed("partition-1", p.name, "sideLeft", {
						x0: r2$4(inner[0] - th),
						x1: inner[0],
						y0: 0,
						y1: p.depth,
						z0,
						z1
					}, "TOP", { screwedToFixedPanels: true }));
					parts.push(placed("partition-2", p.name, "sideRight", {
						x0: inner[1],
						x1: r2$4(inner[1] + th),
						y0: 0,
						y1: p.depth,
						z0,
						z1
					}, "TOP", { screwedToFixedPanels: true }));
				} else for (let i = 0; i < p.qty; i++) parts.push(loose(`partition-${i + 1}`, p.name, p.width, p.depth, th, "TOP"));
				break;
			case "Front rail":
				parts.push(placed("front-rail", p.name, "horizUp", {
					...between,
					y0: 0,
					y1: p.depth,
					z0: r2$4(carcassH - th),
					z1: carcassH
				}, "TOP", { joinsSides: true }));
				break;
			case "Back rail":
				parts.push(placed("back-rail", p.name, "horizUp", {
					...between,
					y0: r2$4(layout.backRailBackY - p.depth),
					y1: layout.backRailBackY,
					z0: r2$4(carcassH - th),
					z1: carcassH
				}, "TOP", { joinsSides: true }));
				break;
			case "Bottom rail":
				parts.push(placed("bottom-rail", p.name, "upright", {
					...between,
					y0: r2$4(layout.bottomRailBackY - th),
					y1: layout.bottomRailBackY,
					z0: T$1,
					z1: r2$4(T$1 + p.depth)
				}, "TOP", { joinsSides: true }));
				break;
			case "Shelf (18mm)":
				for (let i = 0; i < p.qty; i++) {
					const z0 = shelfZs[shelfIdx++];
					const lift = p.doubleShelf ? th : 0;
					parts.push(placed(`shelf-${shelfIdx}`, p.name, "horizUp", {
						x0: r2$4(W / 2 - p.width / 2),
						x1: r2$4(W / 2 + p.width / 2),
						y0: 0,
						y1: p.depth,
						z0: r2$4(z0 + lift),
						z1: r2$4(z0 + lift + th)
					}, "TOP", {
						adjustable: true,
						plannedHeight: z0
					}));
				}
				break;
			case "Shelf layer (18mm)":
				for (let i = 0; i < p.qty; i++) {
					const z0 = shelfZs[i];
					parts.push(placed(`shelf-layer-${i + 1}`, p.name, "horizUp", {
						x0: r2$4(W / 2 - p.width / 2),
						x1: r2$4(W / 2 + p.width / 2),
						y0: 0,
						y1: p.depth,
						z0,
						z1: r2$4(z0 + th)
					}, "TOP"));
				}
				break;
			case "Back panel (HDF)":
				parts.push(placed("back", p.name, "upright", {
					x0: r2$4(W / 2 - p.width / 2),
					x1: r2$4(W / 2 + p.width / 2),
					y0: layout.backFrontY,
					y1: r2$4(layout.backFrontY + th),
					z0: r2$4(layout.backBottomZ),
					z1: r2$4(layout.backBottomZ + p.depth)
				}, "TOP"));
				break;
			default: for (let i = 0; i < p.qty; i++) {
				const id = `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}${p.qty > 1 ? `-${i + 1}` : ""}`;
				parts.push(loose(id, p.name, p.width, p.depth, th, "TOP"));
			}
		}
	});
	const sides = doorHingeSides(result.doors, config);
	result.doors.forEach((d, i) => {
		if (d.glassDoor) return;
		parts.push(loose(`door-${i + 1}`, "Door", d.height, d.width, T$1, "BOTTOM", {
			hingeSide: sides[i],
			hingeCount: d.hinges
		}));
	});
	result.drawerFronts.forEach((d, i) => {
		parts.push(loose(`drawer-front-${i + 1}`, "Drawer front", d.height, d.width, T$1, "BOTTOM"));
	});
	return {
		parts,
		cabinet: {
			W,
			D,
			carcassH
		}
	};
}
function toCabinet(part, x, y, z = 0) {
	const { origin: o, xAxis: a, yAxis: b, zAxis: c } = part.frame;
	return [
		0,
		1,
		2
	].map((k) => r2$4(o[k] + x * a[k] + y * b[k] + z * c[k]));
}
function toPart(part, p) {
	const { origin: o, xAxis: a, yAxis: b, zAxis: c } = part.frame;
	const d = [
		p[0] - o[0],
		p[1] - o[1],
		p[2] - o[2]
	];
	const dot = (u) => r2$4(u[0] * d[0] + u[1] * d[1] + u[2] * d[2]);
	return [
		dot(a),
		dot(b),
		dot(c)
	];
}
//#endregion
//#region src/features/kitchen_planner/machining/schema.js
var OP_TYPES = Object.freeze({
	HOLE: "HOLE",
	EDGE_HOLE: "EDGE_HOLE",
	GROOVE: "GROOVE"
});
Object.freeze([
	"TOP",
	"BOTTOM",
	"FRONT",
	"BACK",
	"LEFT",
	"RIGHT"
]);
var BOARD_FACES = Object.freeze(["TOP", "BOTTOM"]);
var EDGE_FACES = Object.freeze([
	"FRONT",
	"BACK",
	"LEFT",
	"RIGHT"
]);
var r2$3 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
function hole({ face = "TOP", x, y, diameter, depth, through = false, rule }) {
	return {
		type: OP_TYPES.HOLE,
		face,
		x: r2$3(x),
		y: r2$3(y),
		diameter,
		depth: r2$3(depth),
		through: !!through,
		rule
	};
}
function edgeHole({ face, x, y, z, diameter, depth, rule }, thickness) {
	const zz = z ?? (thickness != null ? thickness / 2 : void 0);
	return {
		type: OP_TYPES.EDGE_HOLE,
		face,
		x: r2$3(x),
		y: r2$3(y),
		z: zz == null ? zz : r2$3(zz),
		diameter,
		depth,
		rule
	};
}
function groove({ face = "TOP", x, y, x2, y2, width, depth, rule }) {
	return {
		type: OP_TYPES.GROOVE,
		face,
		x: r2$3(x),
		y: r2$3(y),
		x2: r2$3(x2),
		y2: r2$3(y2),
		width,
		depth,
		rule
	};
}
var EPS$1 = .01;
var isNum$3 = (v) => typeof v === "number" && Number.isFinite(v);
var near = (a, b) => Math.abs(a - b) <= EPS$1;
function validateOp(op, part) {
	const errs = [];
	const need = (k) => {
		if (!isNum$3(op[k])) errs.push(`${k} must be a number`);
	};
	if (!op || !Object.values(OP_TYPES).includes(op.type)) return [`unknown op type ${op?.type}`];
	if (op.type === OP_TYPES.EDGE_HOLE) {
		if (!EDGE_FACES.includes(op.face)) errs.push(`EDGE_HOLE face must be one of ${EDGE_FACES.join("/")}`);
		[
			"x",
			"y",
			"z",
			"diameter",
			"depth"
		].forEach(need);
	} else {
		if (!BOARD_FACES.includes(op.face)) errs.push(`${op.type} face must be TOP or BOTTOM`);
		if (op.type === OP_TYPES.HOLE) {
			[
				"x",
				"y",
				"diameter",
				"depth"
			].forEach(need);
			if (typeof op.through !== "boolean") errs.push("through must be a boolean");
		} else [
			"x",
			"y",
			"x2",
			"y2",
			"width",
			"depth"
		].forEach(need);
	}
	[
		"diameter",
		"depth",
		"width"
	].forEach((k) => {
		if (isNum$3(op[k]) && op[k] <= 0) errs.push(`${k} must be positive`);
	});
	if (errs.length || !part) return errs;
	const { length: L, width: Wd, thickness: Th } = part;
	const inX = (x) => x >= -.01 && x <= L + EPS$1;
	const inY = (y) => y >= -.01 && y <= Wd + EPS$1;
	if (op.type === OP_TYPES.HOLE) {
		if (!inX(op.x) || !inY(op.y)) errs.push(`hole (${op.x}, ${op.y}) is off the part`);
		if (op.through && !near(op.depth, Th)) errs.push(`through hole depth ${op.depth} != thickness ${Th}`);
		if (!op.through && op.depth >= Th - EPS$1) errs.push(`blind hole depth ${op.depth} reaches the other face; set through`);
	} else if (op.type === OP_TYPES.GROOVE) {
		if (!inX(op.x) || !inX(op.x2) || !inY(op.y) || !inY(op.y2)) errs.push("groove runs off the part");
		if (op.depth >= Th - EPS$1) errs.push(`groove depth ${op.depth} cuts through ${Th}mm board`);
	} else {
		if (!{
			LEFT: near(op.x, 0),
			RIGHT: near(op.x, L),
			FRONT: near(op.y, 0),
			BACK: near(op.y, Wd)
		}[op.face]) errs.push(`edge hole entry (${op.x}, ${op.y}) is not on the ${op.face} edge`);
		if (!inX(op.x) || !inY(op.y)) errs.push("edge hole entry is off the part");
		if (op.z < op.diameter / 2 - EPS$1 || op.z > Th - op.diameter / 2 + EPS$1) errs.push(`edge hole z ${op.z} breaks out of ${Th}mm board`);
		const reach = op.face === "LEFT" || op.face === "RIGHT" ? L : Wd;
		if (op.depth > reach + EPS$1) errs.push("edge hole is deeper than the part");
	}
	return errs;
}
function validatePart(part) {
	const errs = [];
	[
		"length",
		"width",
		"thickness"
	].forEach((k) => {
		if (!isNum$3(part[k]) || part[k] <= 0) errs.push(`${part.id}: ${k} must be positive`);
	});
	if (!BOARD_FACES.includes(part.visibleFace)) errs.push(`${part.id}: visibleFace must be TOP or BOTTOM`);
	if (!Array.isArray(part.machining_ops)) errs.push(`${part.id}: machining_ops must be a list`);
	if (errs.length) return errs;
	part.machining_ops.forEach((op, i) => validateOp(op, part).forEach((e) => errs.push(`${part.id} op ${i} (${op.type}): ${e}`)));
	return errs;
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/hinge.js
function hingePositions(doorHeight, cfg) {
	const n = getHingeCount(doorHeight);
	const first = cfg.endDistance, last = doorHeight - cfg.endDistance;
	return Array.from({ length: n }, (_, i) => first + (last - first) * i / (n - 1));
}
function hingeRule(parts, { cfg }) {
	const c = cfg.hinge;
	parts.filter((p) => p.source === "Door").forEach((door) => {
		if (door.hingeCount === 0) return;
		const y = door.hingeSide === "right" ? door.width - c.edgeDistance : c.edgeDistance;
		hingePositions(door.length, c).forEach((x) => {
			door.machining_ops.push(hole({
				face: "TOP",
				x,
				y,
				diameter: c.cupDiameter,
				depth: c.cupDepth,
				rule: "hinge"
			}));
		});
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/confirmat.js
var r2$2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
function confirmatPositions(length, cfg) {
	if (length <= cfg.shortJointMax) return [r2$2(cfg.shortJointEndDistance), r2$2(length - cfg.shortJointEndDistance)];
	const span = length - 2 * cfg.endDistance;
	let gaps = Math.max(1, Math.ceil(span / cfg.maxSpacing));
	if (length > cfg.middleOverLength) gaps = Math.max(gaps, 2);
	return Array.from({ length: gaps + 1 }, (_, i) => r2$2(cfg.endDistance + span * i / gaps));
}
function confirmatRule(parts, { cfg, config }) {
	const c = cfg.confirmat;
	const sides = {
		left: parts.find((p) => p.id === "side-left"),
		right: parts.find((p) => p.id === "side-right")
	};
	if (!sides.left || !sides.right) return;
	const exposed = config.exposedSides || {};
	parts.filter((p) => p.joinsSides && p.frame).forEach((panel) => {
		const ys = confirmatPositions(panel.width, c);
		[["LEFT", 0], ["RIGHT", panel.length]].forEach(([edge, x]) => {
			const z = panel.thickness / 2;
			const xCab = toCabinet(panel, x, 0, z)[0];
			const side = Math.abs(xCab - sides.left.box.x1) < Math.abs(xCab - sides.right.box.x0) ? sides.left : sides.right;
			const skipFace = c.skipFaceHolesOnExposedSides && exposed[side.side];
			ys.forEach((y) => {
				panel.machining_ops.push(edgeHole({
					face: edge,
					x,
					y,
					z,
					diameter: c.edgeDiameter,
					depth: c.edgeDepth,
					rule: "confirmat"
				}, panel.thickness));
				if (skipFace) return;
				const [sx, sy] = toPart(side, toCabinet(panel, x, y, z));
				side.machining_ops.push(hole({
					face: "BOTTOM",
					x: sx,
					y: sy,
					diameter: c.faceDiameter,
					depth: side.thickness,
					through: true,
					rule: "confirmat"
				}));
			});
		});
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/backGroove.js
var GROOVED = [
	"side-left",
	"side-right",
	"top",
	"bottom"
];
function backGrooveRule(parts, { result }) {
	const g = result.backGroove;
	if (!g) return;
	const side = parts.find((p) => p.id === "side-left");
	if (!side) return;
	const yCab = side.box.y1 - g.setback - g.width / 2;
	parts.filter((p) => GROOVED.includes(p.id) && p.frame).forEach((p) => {
		const [, y] = toPart(p, [
			p.box.x0,
			yCab,
			p.box.z0
		]);
		p.machining_ops.push(groove({
			face: "TOP",
			x: 0,
			y,
			x2: p.length,
			y2: y,
			width: g.width,
			depth: g.depth,
			rule: "back_groove"
		}));
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/shelfPins.js
function shelfPinRule(parts, { cfg, layout }) {
	const c = cfg.shelfPins;
	const sides = parts.filter((p) => p.id === "side-left" || p.id === "side-right");
	const shelves = parts.filter((p) => p.adjustable && p.plannedHeight != null);
	if (sides.length === 0 || shelves.length === 0) return;
	const columns = [c.frontDistance, layout.backInnerY - c.backDistance];
	shelves.forEach((shelf) => {
		const mid = shelf.plannedHeight - c.shelfPinOffset;
		[
			mid - c.pitch,
			mid,
			mid + c.pitch
		].forEach((z) => {
			columns.forEach((y) => {
				sides.forEach((side) => {
					const [x, sy] = toPart(side, [
						side.box.x0,
						y,
						z
					]);
					side.machining_ops.push(hole({
						face: "TOP",
						x,
						y: sy,
						diameter: c.diameter,
						depth: c.depth,
						rule: "shelf_pin"
					}));
				});
			});
		});
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/partitionScrews.js
function partitionScrewRule(parts, { cfg }) {
	const c = cfg.confirmat;
	const fixed = parts.filter((p) => p.source === "Fixed panel" && p.frame);
	if (fixed.length === 0) return;
	parts.filter((p) => p.screwedToFixedPanels && p.frame).forEach((partition) => {
		const ys = confirmatPositions(partition.width, c);
		[["LEFT", 0], ["RIGHT", partition.length]].forEach(([edge, x]) => {
			const z = partition.thickness / 2;
			const zCab = toCabinet(partition, x, 0, z)[2];
			const panel = fixed.find((f) => Math.abs(f.box.z1 - zCab) < .5 || Math.abs(f.box.z0 - zCab) < .5);
			if (!panel) return;
			const below = Math.abs(panel.box.z1 - zCab) < .5;
			ys.forEach((y) => {
				partition.machining_ops.push(edgeHole({
					face: edge,
					x,
					y,
					z,
					diameter: c.edgeDiameter,
					depth: c.edgeDepth,
					rule: "confirmat"
				}, partition.thickness));
				const [px, py] = toPart(panel, toCabinet(partition, x, y, z));
				panel.machining_ops.push(hole({
					face: below ? "BOTTOM" : "TOP",
					x: px,
					y: py,
					diameter: c.faceDiameter,
					depth: panel.thickness,
					through: true,
					rule: "confirmat"
				}));
			});
		});
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/rules/ledGroove.js
var T = 18;
function ledGrooveRule(parts, { cfg, config, layout }) {
	const g = cfg.ledGroove;
	if (config.ledStripShelves && config.subtype === "Open Shelf") {
		if (config.shelfMaterial === "wood") {
			const source = config.shelfDouble ? "Shelf layer (18mm)" : "Shelf (18mm)";
			parts.filter((p) => p.source === source && p.frame).forEach((p) => {
				const [, y] = toPart(p, [
					p.box.x0,
					p.box.y0 + g.shelfFrontDistance,
					p.box.z1
				]);
				p.machining_ops.push(groove({
					face: "BOTTOM",
					x: 0,
					y,
					x2: p.length,
					y2: y,
					width: g.width,
					depth: g.depth,
					rule: "led_groove"
				}));
			});
		}
		parts.filter((p) => p.id === "top" && p.frame).forEach((p) => {
			const [, y] = toPart(p, [
				p.box.x0,
				p.box.y0 + g.shelfFrontDistance,
				p.box.z0
			]);
			p.machining_ops.push(groove({
				face: "TOP",
				x: 0,
				y,
				x2: p.length,
				y2: y,
				width: g.width,
				depth: g.depth,
				rule: "led_groove"
			}));
		});
	}
	if (!config.ledStripInterior) return;
	const yCab = layout.backInnerY - g.backDistance;
	parts.filter((p) => (p.id === "side-left" || p.id === "side-right") && p.frame).forEach((p) => {
		const [, y] = toPart(p, [
			p.box.x0,
			yCab,
			p.box.z0
		]);
		p.machining_ops.push(groove({
			face: "TOP",
			x: T,
			y,
			x2: p.length - T,
			y2: y,
			width: g.width,
			depth: g.depth,
			rule: "led_groove"
		}));
	});
}
//#endregion
//#region src/features/kitchen_planner/machining/index.js
var RULES = [
	hingeRule,
	confirmatRule,
	partitionScrewRule,
	backGrooveRule,
	ledGrooveRule,
	shelfPinRule
];
function carcassLayout(result, config) {
	const side = result.panels.find((p) => p.name === "Side panel");
	const hoodCab = isHoodCabinet(config);
	const bottom = result.panels.find((p) => p.name === (hoodCab ? "Fixed panel" : "Bottom panel"));
	const back = result.panels.find((p) => p.name === "Back panel (HDF)");
	const carcassH = side ? side.width : Number(config.height);
	const bottomD = bottom ? bottom.depth : Number(config.depth);
	const fixedPanelZ = hoodCab ? hoodCabinetSpec(config).shelfZ : (Number(config.baseHeight) || 800) - 18;
	const omt = isOvenMicroTower(config) ? ovenMicroTowerSpec(config) : null;
	const fixedPanelZs = omt ? omt.fixedPanelTops.map((t) => t - 18) : ["Oven Tower", "Double Oven"].includes(config.subtype) ? ovenTowerFixedPanelZs(config) : null;
	const g = result.backGroove;
	if (g) {
		const grooveRear = (side ? side.depth : Number(config.depth)) - g.setback;
		return {
			carcassH,
			backFrontY: grooveRear - (back ? back.thickness : 0),
			backBottomZ: hoodCab ? 0 : 18 - g.backInto,
			backRailBackY: grooveRear - g.width,
			backInnerY: grooveRear - g.width,
			bottomRailBackY: bottomD,
			fixedPanelZ,
			fixedPanelZs,
			omt
		};
	}
	return {
		carcassH,
		backFrontY: bottomD,
		backInnerY: bottomD,
		backBottomZ: 1,
		backRailBackY: bottomD,
		bottomRailBackY: bottomD,
		fixedPanelZ,
		fixedPanelZs,
		omt
	};
}
function buildMachining(config, overrides = {}, rules = RULES) {
	const cfg = mergeConfig(MACHINING_CONFIG, overrides);
	const calc = () => calculateCabinet({
		...config,
		backGroove: cfg.backGroove
	});
	const result = config.constructionSettings ? withRoomBackPanel(config.constructionSettings, calc) : calc();
	const layout = carcassLayout(result, config, cfg);
	const { parts, cabinet } = buildParts(result, config, layout);
	const ctx = {
		config,
		cfg,
		result,
		layout,
		cabinet
	};
	rules.forEach((rule) => rule(parts, ctx));
	return {
		parts,
		errors: parts.flatMap(validatePart),
		result
	};
}
var TOL = .01;
var RADIUS_TOL = .05;
var MIN_SEGMENT = .1;
var MAX_SEGMENTS_TOTAL = 2e3;
var TWO_PI = 2 * Math.PI;
var PARALLEL = 1e-6;
var HOLE_TYPES = [
	"rect",
	"slot",
	"circle",
	"free"
];
var CORNER_TYPES = ["round", "chamfer"];
var OutlineError = class extends Error {
	constructor(code, message, detail = {}) {
		super(message);
		this.code = code;
		this.detail = detail;
	}
	asDict() {
		return {
			code: this.code,
			message: this.message,
			...this.detail
		};
	}
};
var mod = (a, n) => (a % n + n) % n;
var sub$1 = (a, b) => [a[0] - b[0], a[1] - b[1]];
var add = (a, b) => [a[0] + b[0], a[1] + b[1]];
var mul = (a, k) => [a[0] * k, a[1] * k];
var dot$1 = (a, b) => a[0] * b[0] + a[1] * b[1];
var cross = (a, b) => a[0] * b[1] - a[1] * b[0];
var len = (a) => Math.hypot(a[0], a[1]);
var dist = (a, b) => len(sub$1(a, b));
var unit = (a) => {
	const n = len(a);
	return [a[0] / n, a[1] / n];
};
var leftNormal = (a) => [-a[1], a[0]];
var samePoint = (a, b, tol = TOL * 5) => dist(a, b) <= tol;
var isNum$2 = (v) => typeof v === "number" && Number.isFinite(v);
function rnd(v) {
	const r = Math.round(v * 100) / 100;
	return r === 0 ? 0 : r;
}
function asPoint(value, where) {
	if (!Array.isArray(value) || value.length !== 2) throw new OutlineError("bad_point", `${where}: a point must be [x, y].`);
	if (!value.every(isNum$2)) throw new OutlineError("bad_point", `${where}: coordinates must be finite numbers.`);
	return [value[0], value[1]];
}
var Line = class Line {
	constructor(p0, p1) {
		this.kind = "line";
		this.p0 = p0;
		this.p1 = p1;
	}
	get length() {
		return dist(this.p0, this.p1);
	}
	tangentAtStart() {
		return unit(sub$1(this.p1, this.p0));
	}
	tangentAtEnd() {
		return this.tangentAtStart();
	}
	paramOf(p) {
		const d = sub$1(this.p1, this.p0);
		return dot$1(sub$1(p, this.p0), d) / dot$1(d, d) * this.length;
	}
	pointAt(s) {
		return add(this.p0, mul(this.tangentAtStart(), s));
	}
	contains(p, tol = TOL) {
		const s = this.paramOf(p);
		if (s < -tol || s > this.length + tol) return false;
		return dist(this.pointAt(Math.max(0, Math.min(this.length, s))), p) <= tol;
	}
	offset(d) {
		const n = mul(leftNormal(this.tangentAtStart()), d);
		return new Line(add(this.p0, n), add(this.p1, n));
	}
	foot(p) {
		return this.pointAt(this.paramOf(p));
	}
	chordArea() {
		return cross(this.p0, this.p1) / 2;
	}
	bboxPoints() {
		return [this.p0, this.p1];
	}
	withEnds(p0, p1) {
		return new Line(p0, p1);
	}
	reversed() {
		return new Line(this.p1, this.p0);
	}
	translated(d) {
		return new Line(add(this.p0, d), add(this.p1, d));
	}
	toJSON() {
		return {
			type: "line",
			to: [this.p1[0], this.p1[1]]
		};
	}
};
var Arc = class Arc {
	constructor(p0, p1, c, clockwise) {
		this.kind = "arc";
		this.p0 = p0;
		this.p1 = p1;
		this.c = c;
		this.clockwise = clockwise;
		this.r = (dist(p0, c) + dist(p1, c)) / 2;
		this.a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0]);
		const a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0]);
		this.sweep = clockwise ? -mod(this.a0 - a1, TWO_PI) : mod(a1 - this.a0, TWO_PI);
	}
	get orientation() {
		return this.clockwise ? -1 : 1;
	}
	get length() {
		return this.r * Math.abs(this.sweep);
	}
	angleOf(p) {
		return Math.atan2(p[1] - this.c[1], p[0] - this.c[0]);
	}
	deltaOf(p) {
		const a = this.angleOf(p);
		return mod(this.clockwise ? this.a0 - a : a - this.a0, TWO_PI);
	}
	paramOf(p) {
		let d = this.deltaOf(p);
		if (d > Math.abs(this.sweep) && d > TWO_PI - .01 / Math.max(this.r, .01)) d -= TWO_PI;
		return d * this.r;
	}
	pointAt(s) {
		const a = this.a0 + this.orientation * s / this.r;
		return [this.c[0] + this.r * Math.cos(a), this.c[1] + this.r * Math.sin(a)];
	}
	tangentAtAngle(a) {
		return [-Math.sin(a) * this.orientation, Math.cos(a) * this.orientation];
	}
	tangentAtStart() {
		return this.tangentAtAngle(this.a0);
	}
	tangentAtEnd() {
		return this.tangentAtAngle(this.a0 + this.sweep);
	}
	contains(p, tol = TOL) {
		if (Math.abs(dist(p, this.c) - this.r) > tol) return false;
		const angtol = tol / Math.max(this.r, tol);
		const d = this.deltaOf(p);
		return d <= Math.abs(this.sweep) + angtol || d >= TWO_PI - angtol;
	}
	offset(d) {
		const r = this.r - this.orientation * d;
		return r <= .01 ? null : {
			c: this.c,
			r
		};
	}
	foot(p) {
		return add(this.c, mul(unit(sub$1(p, this.c)), this.r));
	}
	midpoint() {
		return this.pointAt(this.length / 2);
	}
	chordArea() {
		return cross(this.p0, this.p1) / 2 + this.r * this.r / 2 * (this.sweep - Math.sin(this.sweep));
	}
	bboxPoints() {
		const pts = [this.p0, this.p1];
		const edge = RADIUS_TOL / Math.max(this.r, RADIUS_TOL);
		for (let k = 0; k < 4; k++) {
			const a = k * Math.PI / 2;
			const p = [this.c[0] + this.r * Math.cos(a), this.c[1] + this.r * Math.sin(a)];
			const d = this.deltaOf(p);
			if (d > edge && d < Math.abs(this.sweep) - edge) pts.push(p);
		}
		return pts;
	}
	withEnds(p0, p1) {
		return new Arc(p0, p1, this.c, this.clockwise);
	}
	reversed() {
		return new Arc(this.p1, this.p0, this.c, !this.clockwise);
	}
	translated(d) {
		return new Arc(add(this.p0, d), add(this.p1, d), add(this.c, d), this.clockwise);
	}
	toJSON() {
		return {
			type: "arc",
			to: [this.p1[0], this.p1[1]],
			center: [this.c[0], this.c[1]],
			clockwise: this.clockwise
		};
	}
};
function arcCenterFromRadius(p0, p1, r, large, clockwise, where = "Arc") {
	const half = dist(p0, p1) / 2;
	if (half < .01) throw new OutlineError("zero_length", `${where}: the arc starts and ends at the same point.`);
	if (r < half - .05) throw new OutlineError("radius_too_small", `${where}: radius ${r} is smaller than half the distance between its ends (${half.toFixed(2)}).`);
	const h = Math.sqrt(Math.max(0, r * r - half * half));
	return add(mul(add(p0, p1), .5), mul(leftNormal(unit(sub$1(p1, p0))), (clockwise === large ? 1 : -1) * h));
}
function parseLoop(raw, where) {
	if (!Array.isArray(raw) || raw.length < 2) throw new OutlineError("too_few_segments", `${where}: a closed outline needs at least 2 segments.`);
	if (raw.length > 500) throw new OutlineError("too_many_segments", `${where}: at most 500 segments.`);
	raw.forEach((seg, i) => {
		if (!seg || typeof seg !== "object" || !["line", "arc"].includes(seg.type)) throw new OutlineError("bad_segment", `${where} segment ${i + 1}: type must be "line" or "arc".`, { segment: i });
	});
	const ends = raw.map((seg, i) => asPoint(seg.to, `${where} segment ${i + 1}`));
	return raw.map((seg, i) => {
		const label = `${where} segment ${i + 1}`;
		const p0 = ends[(i - 1 + raw.length) % raw.length];
		const p1 = ends[i];
		if (seg.type === "line") return new Line(p0, p1);
		const clockwise = seg.clockwise ?? false;
		if (typeof clockwise !== "boolean") throw new OutlineError("bad_segment", `${label}: clockwise must be true or false.`, { segment: i });
		let c;
		if (seg.center != null) c = asPoint(seg.center, label);
		else {
			const r = seg.radius;
			if (!isNum$2(r) || r <= 0) throw new OutlineError("bad_segment", `${label}: an arc needs a center or a positive radius.`, { segment: i });
			const large = seg.large ?? false;
			if (typeof large !== "boolean") throw new OutlineError("bad_segment", `${label}: large must be true or false.`, { segment: i });
			c = arcCenterFromRadius(p0, p1, r, large, clockwise, label);
		}
		return new Arc(p0, p1, c, clockwise);
	});
}
function checkSegments(loop, where) {
	loop.forEach((seg, i) => {
		const label = `${where} segment ${i + 1}`;
		if (seg.kind === "line" && dist(seg.p0, seg.p1) < .01) throw new OutlineError("zero_length", `${label} has zero length.`, { segment: i });
		if (seg.kind === "arc") {
			if (dist(seg.p0, seg.p1) < .01) throw new OutlineError("zero_length", `${label}: an arc must not start and end at the same point. Use two arcs for a full circle.`, { segment: i });
			if (Math.abs(dist(seg.p0, seg.c) - dist(seg.p1, seg.c)) > .05) throw new OutlineError("bad_arc", `${label}: the center is not the same distance from both ends of the arc.`, { segment: i });
		}
		if (seg.length < .1) throw new OutlineError("too_short", `${label} is shorter than ${MIN_SEGMENT} mm.`, { segment: i });
	});
}
var signedArea = (loop) => loop.reduce((s, seg) => s + seg.chordArea(), 0);
var perimeter = (loop) => loop.reduce((s, seg) => s + seg.length, 0);
function bbox(loop) {
	const pts = loop.flatMap((seg) => seg.bboxPoints());
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	return [
		Math.min(...xs),
		Math.min(...ys),
		Math.max(...xs),
		Math.max(...ys)
	];
}
var reverseLoop = (loop) => loop.slice().reverse().map((seg) => seg.reversed());
var oriented = (loop, ccw) => signedArea(loop) > 0 === ccw ? loop : reverseLoop(loop);
function lineLine(a, b) {
	const d1 = sub$1(a.p1, a.p0);
	const d2 = sub$1(b.p1, b.p0);
	const den = cross(d1, d2);
	if (Math.abs(den) < 1e-12 * Math.max(1, len(d1) * len(d2))) {
		if (Math.abs(cross(d1, sub$1(b.p0, a.p0))) / Math.max(len(d1), 1e-12) > .01) return [];
		return [a.p0, a.p1].filter((p) => b.contains(p)).concat([b.p0, b.p1].filter((p) => a.contains(p)));
	}
	const t = cross(sub$1(b.p0, a.p0), d2) / den;
	const p = add(a.p0, mul(d1, t));
	return a.contains(p) && b.contains(p) ? [p] : [];
}
function infiniteLineCircle(p0, d, c, r, touch = TOL) {
	const f = sub$1(p0, c);
	const a = dot$1(d, d);
	const b = 2 * dot$1(f, d);
	const cc = dot$1(f, f) - r * r;
	const disc = b * b - 4 * a * cc;
	if (disc < 0) {
		const foot = add(p0, mul(d, -b / (2 * a)));
		return Math.abs(dist(foot, c) - r) <= touch ? [foot] : [];
	}
	const sq = Math.sqrt(disc);
	return [add(p0, mul(d, (-b - sq) / (2 * a))), add(p0, mul(d, (-b + sq) / (2 * a)))];
}
function circleCircle(c0, r0, c1, r1, touch = TOL) {
	const d = dist(c0, c1);
	if (d < 1e-12) return Math.abs(r0 - r1) <= touch ? null : [];
	if (d > r0 + r1 + touch || d < Math.abs(r0 - r1) - touch) return [];
	const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d);
	const h2 = r0 * r0 - a * a;
	const h = h2 > 0 ? Math.sqrt(h2) : 0;
	const e = unit(sub$1(c1, c0));
	const m = add(c0, mul(e, a));
	if (h < 1e-9) return [m];
	const n = leftNormal(e);
	return [add(m, mul(n, h)), sub$1(m, mul(n, h))];
}
var lineArc = (line, arc) => infiniteLineCircle(line.p0, sub$1(line.p1, line.p0), arc.c, arc.r).filter((p) => line.contains(p) && arc.contains(p));
function arcArc(a, b) {
	const pts = circleCircle(a.c, a.r, b.c, b.r);
	if (pts === null) return [a.p0, a.p1].filter((p) => b.contains(p)).concat([b.p0, b.p1].filter((p) => a.contains(p)));
	return pts.filter((p) => a.contains(p) && b.contains(p));
}
function intersections(a, b) {
	if (a.kind === "line" && b.kind === "line") return lineLine(a, b);
	if (a.kind === "line") return lineArc(a, b);
	if (b.kind === "line") return lineArc(b, a);
	return arcArc(a, b);
}
var boxesApart = (a, b) => a[2] < b[0] - .01 || b[2] < a[0] - .01 || a[3] < b[1] - .01 || b[3] < a[1] - .01;
var segBox = (seg) => bbox([seg]);
function checkSimple(loop, where) {
	const n = loop.length;
	const boxes = loop.map(segBox);
	for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
		if (boxesApart(boxes[i], boxes[j])) continue;
		const shared = [];
		if (j === i + 1) shared.push(loop[i].p1);
		if (i === 0 && j === n - 1) shared.push(loop[0].p0);
		for (const p of intersections(loop[i], loop[j])) if (!shared.some((s) => samePoint(p, s))) throw new OutlineError("self_intersecting", `${where} crosses itself between segments ${i + 1} and ${j + 1} near (${p[0].toFixed(1)}, ${p[1].toFixed(1)}).`, {
			segments: [i, j],
			point: [rnd(p[0]), rnd(p[1])]
		});
	}
}
var angleBetween = (a, b) => Math.atan2(cross(a, b), dot$1(a, b));
function winding(loop, p) {
	let total = 0;
	for (const seg of loop) {
		let change = angleBetween(sub$1(seg.p0, p), sub$1(seg.p1, p));
		if (seg.kind === "arc" && dist(p, seg.c) < seg.r && change * seg.orientation <= 0) change += TWO_PI * seg.orientation;
		total += change;
	}
	return Math.round(total / TWO_PI);
}
var inside = (loop, p) => winding(loop, p) !== 0;
function loopsCross(a, b) {
	const boxesB = b.map(segBox);
	for (const sa of a) {
		const boxA = segBox(sa);
		for (let j = 0; j < b.length; j++) {
			if (boxesApart(boxA, boxesB[j])) continue;
			const pts = intersections(sa, b[j]);
			if (pts.length) return pts[0];
		}
	}
	return null;
}
var samplePoint = (loop) => loop[0].pointAt(loop[0].length / 2);
var at = (p) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
function checkHoles(contour, holes) {
	holes.forEach((hole, k) => {
		const hit = loopsCross(contour, hole);
		if (hit) throw new OutlineError("hole_crosses_outline", `Hole ${k + 1} touches or crosses the outline near ${at(hit)}.`, { hole: k });
		if (!inside(contour, samplePoint(hole))) throw new OutlineError("hole_outside", `Hole ${k + 1} is outside the outline.`, { hole: k });
	});
	for (let k = 0; k < holes.length; k++) for (let m = k + 1; m < holes.length; m++) {
		const hit = loopsCross(holes[k], holes[m]);
		if (hit) throw new OutlineError("holes_overlap", `Holes ${k + 1} and ${m + 1} touch or overlap near ${at(hit)}.`, { holes: [k, m] });
		if (inside(holes[k], samplePoint(holes[m])) || inside(holes[m], samplePoint(holes[k]))) throw new OutlineError("holes_overlap", `Hole ${k + 1} and hole ${m + 1} are one inside the other.`, { holes: [k, m] });
	}
}
function roundedSegment(seg) {
	const p0 = [rnd(seg.p0[0]), rnd(seg.p0[1])];
	const p1 = [rnd(seg.p1[0]), rnd(seg.p1[1])];
	return seg.kind === "line" ? new Line(p0, p1) : new Arc(p0, p1, [rnd(seg.c[0]), rnd(seg.c[1])], seg.clockwise);
}
function roundedLoop(loop) {
	const out = loop.map(roundedSegment);
	for (let i = 0; i < out.length; i++) {
		const prev = out[(i - 1 + out.length) % out.length];
		if (out[i].p0[0] !== prev.p1[0] || out[i].p0[1] !== prev.p1[1]) out[i] = out[i].withEnds(prev.p1, out[i].p1);
	}
	return out;
}
var loopToJSON = (loop) => loop.map((seg) => seg.toJSON());
function validateLoops(contour, holes) {
	checkSegments(contour, "Outline");
	checkSimple(contour, "Outline");
	if (Math.abs(signedArea(contour)) < .01) throw new OutlineError("zero_area", "The outline has no area.");
	holes.forEach((hole, k) => {
		checkSegments(hole, `Hole ${k + 1}`);
		checkSimple(hole, `Hole ${k + 1}`);
		if (Math.abs(signedArea(hole)) < .01) throw new OutlineError("zero_area", `Hole ${k + 1} has no area.`, { hole: k });
	});
	checkHoles(contour, holes);
}
function parseOutline(outline) {
	if (!outline || typeof outline !== "object") throw new OutlineError("bad_outline", "The outline must be an object with contour and holes.");
	const holesRaw = outline.holes || [];
	if (!Array.isArray(holesRaw)) throw new OutlineError("bad_outline", "holes must be a list of closed contours.");
	const contour = parseLoop(outline.contour, "Outline");
	const holes = holesRaw.map((h, k) => parseLoop(h, `Hole ${k + 1}`));
	if (contour.length + holes.reduce((s, h) => s + h.length, 0) > 2e3) throw new OutlineError("too_many_segments", `At most ${MAX_SEGMENTS_TOTAL} segments in one part.`);
	return {
		contour,
		holes
	};
}
function normalizeLoops(contour, holes) {
	checkSegments(contour, "Outline");
	holes.forEach((hole, k) => checkSegments(hole, `Hole ${k + 1}`));
	const c = oriented(contour, true);
	const hs = holes.map((h) => oriented(h, false));
	const [x0, y0] = bbox(c);
	const shift = [rnd(-x0), rnd(-y0)];
	const outContour = roundedLoop(c.map((s) => s.translated(shift)));
	const outHoles = hs.map((h) => roundedLoop(h.map((s) => s.translated(shift))));
	validateLoops(outContour, outHoles);
	return {
		contour: outContour,
		holes: outHoles,
		shift
	};
}
var r2$1 = (v) => Math.round(v * 100) / 100;
function measure(outline) {
	const { contour, holes } = parseOutline(outline);
	const [x0, y0, x1, y1] = bbox(contour);
	const outer = Math.abs(signedArea(contour));
	const cut = holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
	return {
		area_mm2: r2$1(outer - cut),
		outer_area_mm2: r2$1(outer),
		holes_area_mm2: r2$1(cut),
		perimeter_mm: r2$1(perimeter(contour)),
		holes_perimeter_mm: r2$1(holes.reduce((s, h) => s + perimeter(h), 0)),
		bbox: {
			min_x: rnd(x0),
			min_y: rnd(y0),
			max_x: rnd(x1),
			max_y: rnd(y1),
			width: rnd(x1 - x0),
			height: rnd(y1 - y0)
		},
		hole_count: holes.length,
		edges: contour.map((seg, i) => ({
			id: `c${i}`,
			type: seg.kind,
			length_mm: r2$1(seg.length)
		})),
		hole_edges: holes.map((h, k) => h.map((seg, i) => ({
			id: `h${k}s${i}`,
			type: seg.kind,
			length_mm: r2$1(seg.length)
		})))
	};
}
function number$1(spec, key, where, { minimum = null, fallback, positive = false } = {}) {
	const v = spec[key] ?? fallback;
	if (!isNum$2(v)) throw new OutlineError("bad_value", `${where}: ${key} must be a number.`);
	if (positive && v <= 0) throw new OutlineError("bad_value", `${where}: ${key} must be greater than 0.`);
	if (minimum !== null && v < minimum) throw new OutlineError("bad_value", `${where}: ${key} must be at least ${minimum}.`);
	return v;
}
function meet(a, b) {
	if (!a || !b) return [];
	if (a instanceof Line && b instanceof Line) {
		const d1 = sub$1(a.p1, a.p0);
		const d2 = sub$1(b.p1, b.p0);
		const den = cross(d1, d2);
		if (Math.abs(den) < PARALLEL * dist(a.p0, a.p1) * dist(b.p0, b.p1)) return [];
		return [add(a.p0, mul(d1, cross(sub$1(b.p0, a.p0), d2) / den))];
	}
	if (a instanceof Line) return infiniteLineCircle(a.p0, sub$1(a.p1, a.p0), b.c, b.r);
	if (b instanceof Line) return infiniteLineCircle(b.p0, sub$1(b.p1, b.p0), a.c, a.r);
	return circleCircle(a.c, a.r, b.c, b.r) || [];
}
var turn = (incoming, outgoing) => cross(incoming.tangentAtEnd(), outgoing.tangentAtStart());
function roundCorner(incoming, outgoing, r, where) {
	const t = turn(incoming, outgoing);
	if (Math.abs(t) < PARALLEL) throw new OutlineError("corner_straight", `${where}: the segments meet in a straight line, there is no corner to round.`);
	const side = t > 0 ? 1 : -1;
	const vertex = incoming.p1;
	const candidates = meet(incoming.offset(side * r), outgoing.offset(side * r)).sort((p, q) => dist(p, vertex) - dist(q, vertex));
	for (const c of candidates) {
		const ta = incoming.foot(c);
		const tb = outgoing.foot(c);
		if (incoming.contains(ta) && outgoing.contains(tb)) return [
			ta,
			new Arc(ta, tb, c, side < 0),
			tb
		];
	}
	throw new OutlineError("corner_too_large", `${where}: radius ${r} does not fit between the neighbouring segments.`);
}
function chamferCorner(incoming, outgoing, s, where) {
	if (Math.abs(turn(incoming, outgoing)) < PARALLEL) throw new OutlineError("corner_straight", `${where}: the segments meet in a straight line, there is no corner to chamfer.`);
	if (s >= incoming.length - .01 || s >= outgoing.length - .01) throw new OutlineError("corner_too_large", `${where}: chamfer ${s} is longer than a neighbouring segment.`);
	const ta = incoming.pointAt(incoming.length - s);
	const tb = outgoing.pointAt(s);
	return [
		ta,
		new Line(ta, tb),
		tb
	];
}
function parseTreatments(raw, count) {
	if (raw == null || raw === "") return /* @__PURE__ */ new Map();
	if (!Array.isArray(raw)) throw new OutlineError("bad_corner", "corner_treatments must be a list.");
	const out = /* @__PURE__ */ new Map();
	for (const spec of raw) {
		if (!spec || typeof spec !== "object") throw new OutlineError("bad_corner", "Each corner treatment must be an object.");
		const { vertex } = spec;
		if (!Number.isInteger(vertex) || vertex < 0 || vertex >= count) throw new OutlineError("bad_corner", `Corner treatment vertex must be a whole number from 0 to ${count - 1}.`);
		if (out.has(vertex)) throw new OutlineError("bad_corner", `Corner ${vertex + 1} has more than one treatment.`, { vertex });
		if (!CORNER_TYPES.includes(spec.type)) throw new OutlineError("bad_corner", `Corner ${vertex + 1}: type must be "round" or "chamfer".`, { vertex });
		out.set(vertex, [spec.type, number$1(spec, "size", `Corner ${vertex + 1}`, { positive: true })]);
	}
	return out;
}
function applyCorners(loop, treatments) {
	const n = loop.length;
	if (!treatments.size) return loop;
	const corners = /* @__PURE__ */ new Map();
	for (const [vertex, [kind, size]] of treatments) {
		const incoming = loop[(vertex - 1 + n) % n];
		const outgoing = loop[vertex];
		corners.set(vertex, (kind === "round" ? roundCorner : chamferCorner)(incoming, outgoing, size, `Corner ${vertex + 1}`));
	}
	const out = [];
	loop.forEach((seg, i) => {
		const next = (i + 1) % n;
		const start = corners.has(i) ? corners.get(i)[2] : seg.p0;
		const end = corners.has(next) ? corners.get(next)[0] : seg.p1;
		const s0 = seg.paramOf(start);
		const s1 = seg.paramOf(end);
		if (s1 < s0 - .01) throw new OutlineError("corner_too_large", `The corners at both ends of segment ${i + 1} overlap. Use smaller sizes.`, { segment: i });
		if (corners.has(i)) out.push(corners.get(i)[1]);
		if (s1 - s0 > .01) out.push(seg.withEnds(start, end));
	});
	return out;
}
function rotate(p, angle) {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
}
function place(loop, center, angle) {
	const tr = (p) => add(rotate(p, angle), center);
	return loop.map((seg) => seg.kind === "line" ? new Line(tr(seg.p0), tr(seg.p1)) : new Arc(tr(seg.p0), tr(seg.p1), tr(seg.c), seg.clockwise));
}
function circleLoop(r) {
	const a = [r, 0];
	const b = [-r, 0];
	return [new Arc(a, b, [0, 0], false), new Arc(b, a, [0, 0], false)];
}
function slotLoop(length, width, where) {
	const r = width / 2;
	const a = length / 2 - r;
	if (a < -.01) throw new OutlineError("bad_value", `${where}: the slot length must be at least its width.`);
	if (a <= .01) return circleLoop(r);
	const p = [
		[-a, -r],
		[a, -r],
		[a, r],
		[-a, r]
	];
	return [
		new Line(p[0], p[1]),
		new Arc(p[1], p[2], [a, 0], false),
		new Line(p[2], p[3]),
		new Arc(p[3], p[0], [-a, 0], false)
	];
}
function rectLoop(width, height, radius, where) {
	const w = width / 2;
	const h = height / 2;
	const p = [
		[-w, -h],
		[w, -h],
		[w, h],
		[-w, h]
	];
	const loop = p.map((_, i) => new Line(p[(i + 3) % 4], p[i]));
	if (radius <= 0) return loop;
	if (radius > Math.min(width, height) / 2 + .01) throw new OutlineError("corner_too_large", `${where}: corner radius ${radius} is more than half the width or height.`);
	const r = Math.min(radius, Math.min(width, height) / 2);
	return applyCorners(loop, new Map([
		0,
		1,
		2,
		3
	].map((i) => [i, ["round", r]])));
}
function holeLoop(spec, k) {
	const where = `Hole ${k + 1}`;
	if (!spec || typeof spec !== "object" || !HOLE_TYPES.includes(spec.type)) throw new OutlineError("bad_hole", `${where}: type must be one of ${HOLE_TYPES.join(", ")}.`, { hole: k });
	if (spec.type === "free") return parseLoop(spec.contour, where);
	const center = [number$1(spec, "cx", where), number$1(spec, "cy", where)];
	const angle = number$1(spec, "angle", where, { fallback: 0 }) * Math.PI / 180;
	let loop;
	if (spec.type === "circle") loop = circleLoop(number$1(spec, "diameter", where, { positive: true }) / 2);
	else if (spec.type === "slot") loop = slotLoop(number$1(spec, "length", where, { positive: true }), number$1(spec, "width", where, { positive: true }), where);
	else loop = rectLoop(number$1(spec, "width", where, { positive: true }), number$1(spec, "height", where, { positive: true }), number$1(spec, "corner_radius", where, {
		minimum: 0,
		fallback: 0
	}), where);
	return place(loop, center, angle);
}
var shiftPoint = (p, shift) => [rnd(p[0] + shift[0]), rnd(p[1] + shift[1])];
function shiftSegments(raw, shift) {
	return raw.map((seg) => {
		const moved = {
			...seg,
			to: shiftPoint(seg.to, shift)
		};
		if (seg.center != null) moved.center = shiftPoint(seg.center, shift);
		return moved;
	});
}
function shiftedSource(source, shift) {
	const holes = (source.holes || []).map((spec) => {
		if (spec.type === "free") return {
			...spec,
			contour: shiftSegments(spec.contour, shift)
		};
		const [cx, cy] = shiftPoint([spec.cx, spec.cy], shift);
		return {
			...spec,
			cx,
			cy
		};
	});
	return {
		...source,
		version: 1,
		contour: shiftSegments(source.contour, shift),
		holes,
		corner_treatments: [...source.corner_treatments || []]
	};
}
function checkNominal(source) {
	const { nominal } = source;
	if (nominal == null) return;
	if (typeof nominal !== "object") throw new OutlineError("bad_value", "nominal must be an object with width and height.");
	number$1(nominal, "width", "Typed size", { positive: true });
	number$1(nominal, "height", "Typed size", { positive: true });
}
function resolveSourceLoops(source) {
	if (!source || typeof source !== "object") throw new OutlineError("bad_outline", "outline_source must be an object.");
	checkNominal(source);
	const holesRaw = source.holes || [];
	if (!Array.isArray(holesRaw)) throw new OutlineError("bad_outline", "outline_source holes must be a list.");
	const base = parseLoop(source.contour, "Outline");
	return {
		base,
		contour: applyCorners(base, parseTreatments(source.corner_treatments, base.length)),
		holes: holesRaw.map((spec, k) => holeLoop(spec, k))
	};
}
function resolveSource(source) {
	const { contour, holes } = resolveSourceLoops(source);
	const n = normalizeLoops(contour, holes);
	return {
		outline: {
			version: 1,
			contour: loopToJSON(n.contour),
			holes: n.holes.map(loopToJSON)
		},
		source: shiftedSource(source, n.shift),
		shift: n.shift
	};
}
//#endregion
//#region src/features/furniture/features.js
var FEATURE_TYPES = [
	"groove",
	"v_groove",
	"flute_array"
];
var PROFILES = [
	"flat",
	"round",
	"v"
];
var V_ANGLES = [
	60,
	90,
	120
];
var DIRECTIONS = [
	"vertical",
	"horizontal",
	"angle"
];
var SPACING_ALONG = ["straight", "arc"];
var FACES = ["front", "back"];
var MAX_GROOVES = 2e3;
var MAX_ID = 20;
var SAMPLE_AT = .37;
var CLEAR_STEP = .25;
var CLEAR_SAMPLES = 4e4;
var BISECT = 40;
var KIND_NAMES = {
	groove: "Groove",
	v_groove: "V-groove",
	flute_array: "Groove array"
};
var dot = (a, b) => a[0] * b[0] + a[1] * b[1];
var sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
var isNum$1 = (v) => typeof v === "number" && Number.isFinite(v);
function fmt(v) {
	const s = (Math.round(v * 100) / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
	return s === "-0" || s === "" ? "0" : s;
}
var labelOf = (feature, index) => `${KIND_NAMES[feature?.type] || "Feature"} ${index + 1}`;
function number(raw, key, where, index, { positive = false, minimum = null, fallback = null, required = true } = {}) {
	const v = raw[key];
	if (v == null) {
		if (fallback != null || !required) return fallback;
		throw new OutlineError("bad_value", `${where}: ${key} is required.`, { feature: index });
	}
	if (!isNum$1(v)) throw new OutlineError("bad_value", `${where}: ${key} must be a number.`, { feature: index });
	if (positive && v <= 0) throw new OutlineError("bad_value", `${where}: ${key} must be greater than 0.`, { feature: index });
	if (minimum != null && v < minimum) throw new OutlineError("bad_value", `${where}: ${key} must be at least ${fmt(minimum)}.`, { feature: index });
	return v;
}
function choice(raw, key, options, where, index, fallback) {
	const v = raw[key] ?? fallback;
	if (!options.includes(v)) throw new OutlineError("bad_value", `${where}: ${key} must be one of ${options.join(", ")}.`, { feature: index });
	return v;
}
function cleanPath(raw, where, index) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new OutlineError("bad_feature", `${where}: path must be an object with from and segments.`, { feature: index });
	const start = asPoint(raw.from, `${where} path start`);
	const segs = raw.segments;
	if (!Array.isArray(segs) || !segs.length) throw new OutlineError("bad_feature", `${where}: the path needs at least one segment.`, { feature: index });
	if (segs.length > 200) throw new OutlineError("bad_feature", `${where}: at most 200 path segments.`, { feature: index });
	return {
		from: start,
		segments: segs.map((seg, i) => {
			const label = `${where} path segment ${i + 1}`;
			if (!seg || typeof seg !== "object" || !["line", "arc"].includes(seg.type)) throw new OutlineError("bad_feature", `${label}: type must be "line" or "arc".`, { feature: index });
			const clean = {
				type: seg.type,
				to: asPoint(seg.to, label)
			};
			if (seg.type === "arc") {
				const clockwise = seg.clockwise ?? false;
				if (typeof clockwise !== "boolean") throw new OutlineError("bad_feature", `${label}: clockwise must be true or false.`, { feature: index });
				clean.clockwise = clockwise;
				if (seg.center != null) clean.center = asPoint(seg.center, label);
				else {
					if (!isNum$1(seg.radius) || seg.radius <= 0) throw new OutlineError("bad_feature", `${label}: an arc needs a center or a positive radius.`, { feature: index });
					const large = seg.large ?? false;
					if (typeof large !== "boolean") throw new OutlineError("bad_feature", `${label}: large must be true or false.`, { feature: index });
					clean.radius = seg.radius;
					clean.large = large;
				}
			}
			return clean;
		})
	};
}
function cleanFeature(raw, index, seen) {
	if (!raw || typeof raw !== "object" || !FEATURE_TYPES.includes(raw.type)) throw new OutlineError("bad_feature", `Feature ${index + 1}: type must be one of ${FEATURE_TYPES.join(", ")}.`, { feature: index });
	const where = labelOf(raw, index);
	const id = raw.id;
	if (typeof id !== "string" || !id.trim() || id.length > MAX_ID) throw new OutlineError("bad_feature", `${where}: id must be a short text.`, { feature: index });
	if (seen.has(id)) throw new OutlineError("bad_feature", `${where}: id "${id}" is used twice.`, { feature: index });
	seen.add(id);
	const bit = raw.bit || "";
	if (typeof bit !== "string" || bit.length > 60) throw new OutlineError("bad_value", `${where}: bit must be a text of at most 60 characters.`, { feature: index });
	const out = {
		id,
		type: raw.type,
		face: choice(raw, "face", FACES, where, index, "front"),
		depth: number(raw, "depth", where, index, { positive: true }),
		bit: bit.trim()
	};
	if (raw.type === "groove") {
		out.profile = choice(raw, "profile", ["flat", "round"], where, index, "flat");
		out.width = number(raw, "width", where, index, { positive: true });
		out.path = cleanPath(raw.path, where, index);
		return out;
	}
	if (raw.type === "v_groove") {
		out.profile = "v";
		out.angle = choice(raw, "angle", V_ANGLES, where, index, 90);
		out.path = cleanPath(raw.path, where, index);
		return out;
	}
	out.profile = choice(raw, "profile", PROFILES, where, index, "v");
	if (out.profile === "v") out.angle = choice(raw, "angle", V_ANGLES, where, index, 90);
	else out.width = number(raw, "width", where, index, { positive: true });
	out.spacing = number(raw, "spacing", where, index, { positive: true });
	const count = raw.count ?? null;
	if (count !== null && (!Number.isInteger(count) || count < 1)) throw new OutlineError("bad_value", `${where}: count must be a whole number of at least 1, or empty to fill the face.`, { feature: index });
	out.count = count;
	out.direction = choice(raw, "direction", DIRECTIONS, where, index, "vertical");
	if (out.direction === "angle") out.direction_angle = number(raw, "direction_angle", where, index);
	out.offset = number(raw, "offset", where, index, {
		minimum: 0,
		required: false
	});
	out.spacing_along = choice(raw, "spacing_along", SPACING_ALONG, where, index, "straight");
	const edge = raw.edge ?? null;
	if (edge !== null && (!Number.isInteger(edge) || edge < 0)) throw new OutlineError("bad_value", `${where}: edge must be the number of an outline edge.`, { feature: index });
	out.edge = out.spacing_along === "arc" ? edge : null;
	return out;
}
function cleanFeatures(raw) {
	if (!Array.isArray(raw)) throw new OutlineError("bad_feature", "features must be a list.");
	if (raw.length > 100) throw new OutlineError("bad_feature", `At most 100 features on one part.`);
	const seen = /* @__PURE__ */ new Set();
	return raw.map((f, i) => cleanFeature(f, i, seen));
}
function cutWidth(feature) {
	const { depth } = feature;
	if (feature.profile === "v") return 2 * depth * Math.tan(feature.angle * Math.PI / 180 / 2);
	const { width } = feature;
	if (feature.profile === "round" && depth < width / 2) return 2 * Math.sqrt(depth * (width - depth));
	return width;
}
function buildPath(path) {
	let p = path.from;
	return path.segments.map((raw) => {
		const to = raw.to;
		let seg;
		if (raw.type === "line") seg = new Line(p, to);
		else {
			const c = raw.center != null ? raw.center : arcCenterFromRadius(p, to, raw.radius, raw.large ?? false, raw.clockwise, "Groove path");
			seg = new Arc(p, to, c, raw.clockwise);
		}
		p = to;
		return seg;
	});
}
function segmentDistance(seg, p) {
	if (seg.kind === "line") {
		const e = sub(seg.p1, seg.p0);
		const den = dot(e, e);
		const t = den <= 0 ? 0 : Math.min(Math.max(dot(sub(p, seg.p0), e) / den, 0), 1);
		return dist(p, [seg.p0[0] + e[0] * t, seg.p0[1] + e[1] * t]);
	}
	if (dist(p, seg.c) > 0 && seg.deltaOf(p) <= Math.abs(seg.sweep)) return Math.abs(dist(p, seg.c) - seg.r);
	return Math.min(dist(p, seg.p0), dist(p, seg.p1));
}
function subSegment(seg, a, b) {
	if (a <= 0 && b >= seg.length) return seg;
	const p0 = seg.pointAt(a);
	const p1 = seg.pointAt(b);
	return seg.kind === "line" ? new Line(p0, p1) : new Arc(p0, p1, seg.c, seg.clockwise);
}
var Region = class {
	constructor(outline) {
		const { contour, holes } = parseOutline(outline);
		this.contour = contour;
		this.holes = holes;
		this.boundary = [...contour, ...holes.flat()];
		this.holeBoxes = holes.map((h) => bbox(h));
	}
	blocked(p, clearance) {
		for (let k = 0; k < this.holes.length; k++) {
			const [x0, y0, x1, y1] = this.holeBoxes[k];
			if (p[0] < x0 - clearance || p[0] > x1 + clearance || p[1] < y0 - clearance || p[1] > y1 + clearance) continue;
			if (inside(this.holes[k], p)) return true;
			if (this.holes[k].some((s) => segmentDistance(s, p) < clearance)) return true;
		}
		return false;
	}
	keptIntervals(seg, clearance) {
		const total = seg.length;
		const n = Math.min(Math.max(1, Math.ceil(total / CLEAR_STEP)), CLEAR_SAMPLES);
		const ts = [];
		for (let i = 0; i <= n; i++) ts.push(total * i / n);
		const states = ts.map((t) => this.blocked(seg.pointAt(t), clearance));
		if (!states.some(Boolean)) return [[0, total]];
		const edges = [];
		for (let i = 0; i < n; i++) {
			if (states[i] === states[i + 1]) continue;
			let lo = ts[i];
			let hi = ts[i + 1];
			for (let k = 0; k < BISECT; k++) {
				const mid = (lo + hi) / 2;
				if (this.blocked(seg.pointAt(mid), clearance) === states[i]) lo = mid;
				else hi = mid;
			}
			edges.push((lo + hi) / 2);
		}
		const out = [];
		let start = states[0] ? null : 0;
		edges.forEach((e) => {
			if (start === null) start = e;
			else {
				out.push([start, e]);
				start = null;
			}
		});
		if (start !== null) out.push([start, total]);
		return out.filter(([a, b]) => b - a > TOL);
	}
	clearPieces(segs, clearance) {
		if (!this.holes.length) return [segs];
		const pieces = [];
		let current = [];
		segs.forEach((seg) => {
			const total = seg.length;
			let reachedEnd = false;
			this.keptIntervals(seg, clearance).forEach(([a, b]) => {
				if (a > .01 && current.length) {
					pieces.push(current);
					current = [];
				}
				current.push(subSegment(seg, a, b));
				reachedEnd = b >= total - TOL;
			});
			if (!reachedEnd && current.length) {
				pieces.push(current);
				current = [];
			}
		});
		if (current.length) pieces.push(current);
		return pieces;
	}
	onBoundary(p) {
		return this.boundary.some((s) => s.contains(p));
	}
	strictlyInside(p) {
		return inside(this.contour, p) && !this.holes.some((h) => inside(h, p));
	}
	extent(n) {
		const values = [];
		this.contour.forEach((seg) => {
			values.push(dot(seg.p0, n), dot(seg.p1, n));
			if (seg.kind === "arc") [1, -1].forEach((sign) => {
				const q = [seg.c[0] + sign * seg.r * n[0], seg.c[1] + sign * seg.r * n[1]];
				if (seg.contains(q)) values.push(dot(q, n));
			});
		});
		return [Math.min(...values), Math.max(...values)];
	}
	clipLine(origin, d) {
		const params = [];
		this.boundary.forEach((seg) => {
			if (seg.kind === "line") {
				const e = sub(seg.p1, seg.p0);
				const den = d[0] * e[1] - d[1] * e[0];
				if (Math.abs(den) < 1e-12) return;
				const w = sub(seg.p0, origin);
				const u = (w[0] * e[1] - w[1] * e[0]) / den;
				const q = [origin[0] + d[0] * u, origin[1] + d[1] * u];
				if (seg.contains(q)) params.push(u);
			} else infiniteLineCircle(origin, d, seg.c, seg.r).forEach((q) => {
				if (seg.contains(q)) params.push(dot(sub(q, origin), d));
			});
		});
		params.sort((a, b) => a - b);
		const pieces = [];
		for (let i = 0; i + 1 < params.length; i++) {
			const u0 = params[i];
			const u1 = params[i + 1];
			if (u1 - u0 <= .01) continue;
			const um = u0 + (u1 - u0) * SAMPLE_AT;
			const mid = [origin[0] + d[0] * um, origin[1] + d[1] * um];
			if (this.onBoundary(mid) || !this.strictlyInside(mid)) continue;
			const last = pieces[pieces.length - 1];
			if (last && Math.abs(last[1] - u0) <= .01) last[1] = u1;
			else pieces.push([u0, u1]);
		}
		return pieces.map(([a, b]) => new Line([origin[0] + d[0] * a, origin[1] + d[1] * a], [origin[0] + d[0] * b, origin[1] + d[1] * b]));
	}
	pathExit(segs) {
		for (const seg of segs) {
			const params = [0, seg.length];
			this.boundary.forEach((b) => intersections(seg, b).forEach((q) => params.push(seg.paramOf(q))));
			params.sort((a, b) => a - b);
			for (let i = 0; i + 1 < params.length; i++) {
				if (params[i + 1] - params[i] <= .01) continue;
				const m = seg.pointAt(params[i] + (params[i + 1] - params[i]) * SAMPLE_AT);
				if (!this.onBoundary(m) && !inside(this.contour, m)) return m;
			}
		}
		return null;
	}
};
function directionVectors(feature) {
	let theta;
	if (feature.direction === "vertical") theta = 90;
	else if (feature.direction === "horizontal") theta = 0;
	else theta = (feature.direction_angle % 180 + 180) % 180;
	const t = theta * Math.PI / 180;
	const d = [Math.cos(t), Math.sin(t)];
	let n = [Math.sin(t), -Math.cos(t)];
	if (Math.abs(n[0]) < 1e-9) n = [0, Math.abs(n[1])];
	else if (n[0] < 0) n = [-n[0], -n[1]];
	return {
		d,
		n
	};
}
function referenceArc(region, feature, where, index) {
	const { edge } = feature;
	if (edge != null) {
		if (edge >= region.contour.length || region.contour[edge].kind !== "arc") throw new OutlineError("bad_value", `${where}: outline edge ${edge + 1} is not a curved edge.`, { feature: index });
		return region.contour[edge];
	}
	const arcs = region.contour.filter((s) => s.kind === "arc");
	if (!arcs.length) throw new OutlineError("no_curve", `${where}: spacing along the arc needs a curved edge on the outline.`, { feature: index });
	return arcs.reduce((best, s) => s.length > best.length ? s : best);
}
function lattice(total, spacing, offset, count) {
	if (count != null) {
		if (offset == null) return Array.from({ length: count }, (_, k) => total / 2 + (k - (count - 1) / 2) * spacing);
		return Array.from({ length: count }, (_, k) => offset + k * spacing);
	}
	if (offset == null) {
		const k = Math.floor(total / 2 / spacing + 1e-9);
		return Array.from({ length: 2 * k + 1 }, (_, j) => total / 2 + (j - k) * spacing);
	}
	if (offset > total + .01) return [];
	const n = Math.floor((total - offset) / spacing + 1e-9);
	return Array.from({ length: n + 1 }, (_, j) => offset + j * spacing);
}
function arrayGrooves(region, feature, width, where, index) {
	const { d, n } = directionVectors(feature);
	const [lo, hi] = region.extent(n);
	const { spacing } = feature;
	let total;
	let toPoint;
	if (feature.spacing_along === "arc") {
		const arc = referenceArc(region, feature, where, index);
		total = arc.length;
		toPoint = (s) => arc.pointAt(s);
	} else {
		total = hi - lo;
		toPoint = (s) => [n[0] * (lo + s), n[1] * (lo + s)];
	}
	const clamp = (s) => Math.min(Math.max(s, 0), total);
	const fits = (s) => {
		if (s < -.01 || s > total + .01) return false;
		const p = dot(toPoint(clamp(s)), n);
		return p - lo >= width / 2 - .01 && hi - p >= width / 2 - .01;
	};
	if (feature.count != null && feature.count > 2e3) throw new OutlineError("too_many_grooves", `${where}: at most ${MAX_GROOVES} grooves in one array.`, { feature: index });
	if (spacing < width - .01) throw new OutlineError("spacing_too_small", `${where}: spacing ${fmt(spacing)} mm is smaller than the cut width ${fmt(width)} mm.`, { feature: index });
	let positions = lattice(total, spacing, feature.offset, feature.count);
	if (positions.length > 2e3) throw new OutlineError("too_many_grooves", `${where}: at most ${MAX_GROOVES} grooves in one array.`, { feature: index });
	if (feature.count != null) {
		if (!positions.every(fits)) {
			const fit = lattice(total, spacing, feature.offset, null).filter(fits).length;
			throw new OutlineError("too_many", `${where}: only ${fit} grooves fit at ${fmt(spacing)} mm spacing.`, { feature: index });
		}
	} else positions = positions.filter(fits);
	const grooves = [];
	positions.forEach((s) => {
		const origin = toPoint(clamp(s));
		const lines = region.clipLine(origin, d);
		const pieces = lines.flatMap((line) => region.clearPieces([line], width / 2));
		if (pieces.length) grooves.push({
			at: dot(origin, n),
			pieces
		});
		else if (feature.count != null && !lines.length) throw new OutlineError("outside", `${where}: a groove at ${fmt(s)} mm does not cross the part.`, { feature: index });
	});
	if (!grooves.length) throw new OutlineError("none_fit", `${where}: no groove fits on the part at this spacing.`, { feature: index });
	const ats = grooves.map((g) => g.at).sort((a, b) => a - b);
	for (let i = 0; i + 1 < ats.length; i++) if (ats[i + 1] - ats[i] < width - .01) throw new OutlineError("spacing_too_small", `${where}: some grooves are only ${fmt(ats[i + 1] - ats[i])} mm apart, less than the cut width ${fmt(width)} mm. Increase the spacing or make the curve shallower.`, { feature: index });
	return grooves;
}
function resolveFeature(region, feature, index, thickness) {
	const where = labelOf(feature, index);
	if (feature.depth >= thickness - .01) throw new OutlineError("too_deep", `${where}: depth ${fmt(feature.depth)} mm must be less than the part thickness ${fmt(thickness)} mm.`, { feature: index });
	const width = cutWidth(feature);
	let grooves;
	if (feature.type === "flute_array") grooves = arrayGrooves(region, feature, width, where, index);
	else {
		const segs = buildPath(feature.path);
		if (segs.some((s) => s.length < .01)) throw new OutlineError("bad_feature", `${where}: a path segment has zero length.`, { feature: index });
		const p = region.pathExit(segs);
		if (p) throw new OutlineError("outside", `${where} runs outside the outline near (${p[0].toFixed(1)}, ${p[1].toFixed(1)}).`, {
			feature: index,
			point: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]
		});
		const pieces = region.clearPieces(segs, width / 2);
		if (!pieces.length) throw new OutlineError("outside", `${where} lies inside a hole.`, { feature: index });
		grooves = [{
			at: null,
			pieces
		}];
	}
	return {
		feature,
		index,
		cutWidth: width,
		grooves
	};
}
function resolveFeatures(features, outline, thickness) {
	const region = new Region(outline);
	return features.map((f, i) => resolveFeature(region, f, i, Number(thickness)));
}
var grooveLength = (resolved) => resolved.grooves.reduce((s, g) => s + g.pieces.reduce((a, piece) => a + piece.reduce((b, seg) => b + seg.length, 0), 0), 0);
function validateFeatures(raw, outline, thickness) {
	const features = cleanFeatures(raw);
	return {
		features,
		resolved: resolveFeatures(features, outline, thickness)
	};
}
function evaluateFeatures(raw, outline, thickness) {
	try {
		const { features, resolved } = validateFeatures(raw || [], outline, thickness);
		return {
			features,
			resolved,
			error: null
		};
	} catch (e) {
		if (e instanceof OutlineError) return {
			features: null,
			resolved: null,
			error: e.asDict()
		};
		throw e;
	}
}
function partGrooves(part) {
	if (!Array.isArray(part?.features) || !part.features.length || !part.outline) return {
		resolved: [],
		error: null
	};
	const r = evaluateFeatures(part.features, part.outline, part.thickness);
	return {
		resolved: r.resolved || [],
		error: r.error
	};
}
function grooveTotals(resolvedList) {
	return (resolvedList || []).reduce((t, r) => ({
		count: t.count + r.grooves.length,
		length: t.length + grooveLength(r)
	}), {
		count: 0,
		length: 0
	});
}
//#endregion
//#region src/features/furniture/furniturePieces.js
var EPS = .01;
function isIrregularOutline(outline, width, height) {
	const contour = outline?.contour;
	if (!Array.isArray(contour) || !contour.length) return false;
	if (contour.length !== 4 || contour.some((s) => s.type !== "line")) return true;
	const w = Number(width);
	const h = Number(height);
	const corners = [
		[0, 0],
		[w, 0],
		[w, h],
		[0, h]
	];
	return !contour.every((s) => corners.some(([x, y]) => Math.abs(s.to[0] - x) <= EPS && Math.abs(s.to[1] - y) <= EPS));
}
var ROLE = /^[A-Za-z0-9][A-Za-z0-9_/-]{0,39}$/;
var MAX_SIZE = 6e3;
var isNum = (v) => typeof v === "number" && Number.isFinite(v);
var r2 = (v) => Math.floor(v * 100 + .5) / 100;
function fail(message, role, field = null) {
	throw new OutlineError("bad_override", message, field ? {
		role,
		field
	} : { role });
}
function sizeValue(raw, key, where, role, maximum) {
	const v = raw && typeof raw === "object" ? raw[key] : void 0;
	if (!isNum(v) || v <= 0 || v > maximum) fail(`${where}: ${key} must be a number above 0 and at most ${maximum} mm.`, role, key);
	return r2(v);
}
function cleanSize(raw, where, role) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`${where}: size must be an object with width and height.`, role, "size");
	return {
		width: sizeValue(raw, "width", where, role, MAX_SIZE),
		height: sizeValue(raw, "height", where, role, MAX_SIZE)
	};
}
function sourceBox(source) {
	const base = parseLoop(source.contour, "Outline");
	return bbox(applyCorners(base, parseTreatments(source.corner_treatments, base.length)));
}
function checkFit(source, size, where, role) {
	const [x0, y0, x1, y1] = sourceBox(source);
	const { width: w, height: h } = size;
	if (Math.abs(x0) > .05 || Math.abs(y0) > .05 || Math.abs(x1 - w) > .05 || Math.abs(y1 - h) > .05) fail(`${where}: the outline must keep the full panel size of ${fmt(w)} x ${fmt(h)} mm (it measures ${fmt(x1 - x0)} x ${fmt(y1 - y0)} mm from ${fmt(x0)}, ${fmt(y0)}).`, role, "source");
}
function wrap(error, where, role) {
	return new OutlineError(error.code, `${where}: ${error.message}`, {
		role,
		...error.detail
	});
}
function cleanOverride(raw, role) {
	const where = `Panel ${role}`;
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`${where}: the edit must be an object.`, role);
	const version = raw.version ?? 1;
	if (version !== 1) fail(`${where}: unknown version ${version}.`, role, "version");
	const size = cleanSize(raw.size, where, role);
	const thickness = sizeValue(raw, "thickness", where, role, 100);
	if (!raw.source || typeof raw.source !== "object" || Array.isArray(raw.source)) fail(`${where}: source must be an outline source.`, role, "source");
	let outline;
	let source;
	try {
		checkFit(raw.source, size, where, role);
		({outline, source} = resolveSource(raw.source));
	} catch (e) {
		if (!(e instanceof OutlineError) || e.code === "bad_override") throw e;
		throw wrap(e, where, role);
	}
	let features;
	try {
		({features} = validateFeatures(raw.features || [], outline, thickness));
	} catch (e) {
		if (!(e instanceof OutlineError)) throw e;
		throw wrap(e, where, role);
	}
	const out = {
		version: 1,
		size,
		thickness,
		source,
		outline,
		features
	};
	if (raw.follows != null) {
		if (typeof raw.follows !== "string" || !ROLE.test(raw.follows)) fail(`${where}: follows must name another panel.`, role, "follows");
		out.follows = raw.follows;
	}
	if (raw.stale != null) out.stale = cleanSize(raw.stale, `${where} stale size`, role);
	return out;
}
var hasOverrides = (unit) => !!unit?.panelOverrides && Object.keys(unit.panelOverrides).length > 0;
//#endregion
//#region src/features/unitPanels/faceMap.js
var FACE_MAPS = {
	sideLeft: {
		swap: true,
		flipX: true,
		flipY: true
	},
	sideRight: {
		swap: true,
		flipX: false,
		flipY: false
	},
	up: {
		swap: false,
		flipX: false,
		flipY: false
	},
	down: {
		swap: false,
		flipX: true,
		flipY: false
	},
	front: {
		swap: true,
		flipX: false,
		flipY: false
	}
};
function faceSize(map, length, width) {
	return map.swap ? {
		width: r2(width),
		height: r2(length)
	} : {
		width: r2(length),
		height: r2(width)
	};
}
//#endregion
//#region src/features/unitPanels/kitchenPanels.js
var PANEL_SUBTYPES = ["Side Panel", "Panel"];
function roleMap(role) {
	if (role === "side-left") return FACE_MAPS.sideLeft;
	if (role === "side-right") return FACE_MAPS.sideRight;
	if (role === "bottom") return FACE_MAPS.up;
	if (role === "top") return FACE_MAPS.down;
	if (/^door-\d+$/.test(role) || /^drawer-front-\d+$/.test(role) || role === "panel") return FACE_MAPS.front;
	return null;
}
var KIND = {
	"side-left": "side",
	"side-right": "side",
	bottom: "bottom",
	top: "top"
};
function kitchenPanelKind(role) {
	if (KIND[role]) return KIND[role];
	if (role.startsWith("door-")) return "door";
	if (role.startsWith("drawer-front-")) return "drawerFront";
	return "panel";
}
function isCustomizable(cab) {
	if (!cab) return false;
	if (PANEL_SUBTYPES.includes(cab.subtype)) return true;
	return isCarcassCabinet(cab) && !APPLIANCE_SUBTYPES.includes(cab.subtype);
}
function machiningConfig(cab, extra = {}) {
	return {
		...cabinetConfig(cab),
		hingeSide: cab.hingeSide,
		blindSide: cab.blindSide,
		shelfHeights: cab.shelfHeights,
		...extra
	};
}
function kitchenUnitPanels(cab) {
	if (!isCustomizable(cab)) return [];
	if (PANEL_SUBTYPES.includes(cab.subtype)) {
		const dims = nonCarcassPieceDims(cab);
		if (!(dims.width > 0 && dims.depth > 0)) return [];
		const map = FACE_MAPS.front;
		return [{
			role: "panel",
			kind: "panel",
			map,
			length: r2(dims.width),
			width: r2(dims.depth),
			thickness: dims.thickness || 18,
			size: faceSize(map, dims.width, dims.depth),
			part: null
		}];
	}
	let built;
	try {
		built = buildMachining(machiningConfig(cab), {}, []);
	} catch {
		return [];
	}
	return built.parts.flatMap((part) => {
		const map = roleMap(part.id);
		if (!map) return [];
		return [{
			role: part.id,
			kind: kitchenPanelKind(part.id),
			map,
			length: part.length,
			width: part.width,
			thickness: part.thickness,
			size: faceSize(map, part.length, part.width),
			part
		}];
	});
}
MACHINING_CONFIG.backGroove.depth, MACHINING_CONFIG.backGroove.setback, MACHINING_CONFIG.backGroove.backClearance, MACHINING_CONFIG.backGroove.shelfClearance;
[
	{
		id: "white",
		hex: "#f3f1ec"
	},
	{
		id: "cashmere",
		hex: "#d8cbb8"
	},
	{
		id: "oak",
		hex: "#c49a6c"
	},
	{
		id: "walnut",
		hex: "#6e4b33"
	},
	{
		id: "grey",
		hex: "#8b8d8f"
	},
	{
		id: "green",
		hex: "#5d6b58"
	},
	{
		id: "black",
		hex: "#2c2c2c"
	}
][2].hex;
//#endregion
//#region src/features/unitPanels/refit.js
var CENTRE_BAND = .5;
var SAME = 1e-6;
function anchor(v, from, to) {
	if (Math.abs(v - from / 2) <= CENTRE_BAND) return r2(v * to / from);
	return v <= from / 2 ? v : r2(v + (to - from));
}
function shiftOf(p, from, to) {
	return [anchor(p[0], from.width, to.width) - p[0], anchor(p[1], from.height, to.height) - p[1]];
}
var moved = (p, d) => [r2(p[0] + d[0]), r2(p[1] + d[1])];
var sameShift = (a, b) => Math.abs(a[0] - b[0]) < SAME && Math.abs(a[1] - b[1]) < SAME;
function sagitta(p0, p1, c, clockwise) {
	const arc = new Arc(p0, p1, c, clockwise);
	const half = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2;
	const d = Math.sqrt(Math.max(0, arc.r * arc.r - half * half));
	return Math.abs(arc.sweep) > Math.PI ? arc.r + d : arc.r - d;
}
function centreOf(seg, p0, p1) {
	if (seg.center) return seg.center;
	const half = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2;
	const r = Math.max(seg.radius, half);
	const h = Math.sqrt(Math.max(0, r * r - half * half));
	const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
	const ux = (p1[0] - p0[0]) / (2 * half);
	const uy = (p1[1] - p0[1]) / (2 * half);
	const k = seg.clockwise === !!seg.large ? 1 : -1;
	return [mid[0] - uy * k * h, mid[1] + ux * k * h];
}
var EDGE_TOL = .05;
function axisShift(lo, hi, centre, from, to) {
	const near = Math.abs(lo) <= EDGE_TOL;
	const far = Math.abs(hi - from) <= EDGE_TOL;
	if (near && far) return null;
	if (far) return to - from;
	if (near) return 0;
	return anchor(centre, from, to) - centre;
}
function arcShift(p0, p1, c, clockwise, from, to) {
	const pts = new Arc(p0, p1, c, clockwise).bboxPoints();
	const xs = pts.map((p) => p[0]);
	const ys = pts.map((p) => p[1]);
	const sx = axisShift(Math.min(...xs), Math.max(...xs), c[0], from.width, to.width);
	const sy = axisShift(Math.min(...ys), Math.max(...ys), c[1], from.height, to.height);
	return sx === null || sy === null ? null : [sx, sy];
}
function refitChain(start, segments, from, to, closed) {
	const ends = [start, ...segments.map((s) => s.to)];
	const shifts = ends.map((p) => shiftOf(p, from, to));
	const centres = segments.map((seg, i) => seg.type === "arc" ? centreOf(seg, ends[i], ends[i + 1]) : null);
	segments.map((seg, i) => seg.type === "arc" ? arcShift(ends[i], ends[i + 1], centres[i], !!seg.clockwise, from, to) : null).forEach((d, i) => {
		if (!d) return;
		shifts[i] = d;
		shifts[i + 1] = d;
		if (closed && i === segments.length - 1) shifts[0] = d;
		if (closed && i === 0) shifts[segments.length] = d;
	});
	if (closed) shifts[0] = shifts[segments.length];
	const out = segments.map((seg, i) => {
		const p0 = ends[i];
		const p1 = ends[i + 1];
		const q0 = moved(p0, shifts[i]);
		const q1 = moved(p1, shifts[i + 1]);
		if (seg.type !== "arc") return {
			...seg,
			to: q1
		};
		const c = centres[i];
		if (sameShift(shifts[i], shifts[i + 1])) return {
			type: "arc",
			to: q1,
			center: moved(c, shifts[i]),
			clockwise: !!seg.clockwise
		};
		const s = sagitta(p0, p1, c, !!seg.clockwise);
		const chord = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
		const radius = r2((chord * chord / 4 + s * s) / (2 * s));
		return {
			type: "arc",
			to: q1,
			radius,
			large: s > radius,
			clockwise: !!seg.clockwise
		};
	});
	return {
		start: moved(start, shifts[0]),
		segments: out
	};
}
function refitLoop(contour, from, to) {
	const last = contour[contour.length - 1].to;
	return refitChain(last, contour, from, to, true).segments;
}
function refitHole(spec, from, to) {
	if (spec.type === "free") return {
		...spec,
		contour: refitLoop(spec.contour, from, to)
	};
	const [cx, cy] = moved([spec.cx, spec.cy], shiftOf([spec.cx, spec.cy], from, to));
	return {
		...spec,
		cx,
		cy
	};
}
function refitFeature(f, from, to) {
	if (!f.path) return { ...f };
	const { start, segments } = refitChain(f.path.from, f.path.segments, from, to, false);
	return {
		...f,
		path: {
			from: start,
			segments
		}
	};
}
function refitRaw(override, size) {
	const from = override.size;
	const src = override.source;
	const { stale: _stale, ...rest } = override;
	return {
		...rest,
		size: {
			width: r2(size.width),
			height: r2(size.height)
		},
		source: {
			...src,
			contour: refitLoop(src.contour, from, size),
			holes: (src.holes || []).map((h) => refitHole(h, from, size))
		},
		features: (override.features || []).map((f) => refitFeature(f, from, size))
	};
}
var sameSize$1 = (a, b) => Math.abs(a.width - b.width) < .01 && Math.abs(a.height - b.height) < .01;
function refitOverride(override, size, role) {
	if (sameSize$1(override.size, size)) {
		if (!override.stale) return {
			override,
			applied: override,
			issue: null
		};
		const { stale: _stale, ...rest } = override;
		return {
			override: rest,
			applied: rest,
			issue: null
		};
	}
	try {
		const next = cleanOverride(refitRaw(override, size), role);
		return {
			override: next,
			applied: next,
			issue: null
		};
	} catch (e) {
		if (!(e instanceof OutlineError)) throw e;
		const staleSize = {
			width: r2(size.width),
			height: r2(size.height)
		};
		const kept = override.stale && sameSize$1(override.stale, staleSize) ? override : {
			...override,
			stale: staleSize
		};
		return {
			override: kept,
			applied: null,
			issue: {
				role,
				code: "no_fit",
				message: e.message,
				size: kept.stale,
				drawn: override.size
			}
		};
	}
}
function refitUnitOverrides(overrides, panels) {
	const byRole = new Map(panels.map((p) => [p.role, p]));
	const next = {};
	const applied = {};
	const issues = [];
	let changed = false;
	Object.entries(overrides || {}).forEach(([role, ov]) => {
		const panel = byRole.get(role);
		if (!panel) {
			next[role] = ov;
			issues.push({
				role,
				code: "missing",
				message: `Panel ${role} is no longer part of this unit. Its edit is kept; reset it or change the unit back.`,
				drawn: ov.size
			});
			return;
		}
		const r = refitOverride(ov, panel.size, role);
		next[role] = r.override;
		if (r.override !== ov) changed = true;
		if (r.applied) applied[role] = r.applied;
		if (r.issue) issues.push(r.issue);
	});
	return {
		overrides: next,
		applied,
		issues,
		changed
	};
}
//#endregion
//#region src/features/unitPanels/sync.js
function unitOverrideState(unit, panels) {
	if (!hasOverrides(unit)) return {
		overrides: {},
		applied: {},
		issues: [],
		changed: false
	};
	return refitUnitOverrides(unit.panelOverrides, panels);
}
//#endregion
//#region src/features/unitPanels/pieces.js
function shapeMetrics(override) {
	const m = measure(override.outline);
	const irregular = isIrregularOutline(override.outline, override.size.width, override.size.height);
	const totals = grooveTotals(partGrooves({
		outline: override.outline,
		features: override.features,
		thickness: override.thickness
	}).resolved);
	return {
		irregular,
		areaM2: m.area_mm2 / 1e6,
		cutLength: irregular ? m.perimeter_mm + m.holes_perimeter_mm : m.holes_perimeter_mm,
		grooveCount: totals.count,
		grooveLength: r2(totals.length)
	};
}
//#endregion
//#region src/features/kitchen_planner/machining/pieces.js
var PART_CODES = {
	"side-left": "SL",
	"side-right": "SR",
	bottom: "BOT",
	top: "TOP",
	"fixed-panel": "FX",
	"front-rail": "RF",
	"back-rail": "RB",
	"bottom-rail": "RS",
	back: "BK",
	"back-panel-box-board": "BK",
	"blind-panel": "BP",
	"blind-filler": "BF"
};
function partCode(partId) {
	if (PART_CODES[partId]) return PART_CODES[partId];
	let m;
	if (m = partId.match(/^shelf-(\d+)$/)) return `SH${m[1]}`;
	if (m = partId.match(/^shelf-layer-(\d+)$/)) return `SH${m[1]}B`;
	if (m = partId.match(/^door-(\d+)$/)) return `D${m[1]}`;
	if (m = partId.match(/^drawer-front-(\d+)$/)) return `DF${m[1]}`;
	if (m = partId.match(/^blind-stile-(\d+)$/)) return `BS${m[1]}`;
	if (m = partId.match(/^fixed-panel-(\d+)$/)) return `FX${m[1]}`;
	if (m = partId.match(/^partition-(\d+)$/)) return `PT${m[1]}`;
	return partId.toUpperCase();
}
var FLAT_CODES = {
	Filler: "FIL",
	"Side Panel": "SP",
	"Top Panel": "TP",
	Panel: "PNL",
	"Toe Kick": "TK",
	Shelf: "SHF"
};
var DRAWER_CODES = {
	side: ["SL", "SR"],
	frontback: ["FR", "BK"],
	bottom: ["BT"]
};
var pad2 = (n) => String(n).padStart(2, "0");
var ARABIC_DIGIT = /[٠-٩۰-۹]/g;
function asciiIdPart(value, fallback) {
	return String(value ?? "").replace(ARABIC_DIGIT, (d) => String(d.charCodeAt(0) & 15)).normalize("NFKD").replace(/[^A-Za-z0-9-]+/g, "").replace(/-{2,}/g, "-").replace(/^-|-$/g, "") || fallback;
}
var pieceId = (woNumber, roomNumber, badge, code) => `${asciiIdPart(woNumber, "WO")}-R${roomNumber ?? 0}-${pad2(badge)}-${asciiIdPart(code, "PC")}`;
var allRound = (m) => ({
	T: m,
	B: m,
	L: m,
	R: m
});
var NONE = {
	T: "None",
	B: "None",
	L: "None",
	R: "None"
};
function cabinetPieces(cab, badge, idFor, { constructionSettings = null, kitchenCarcassSku = null, drawerSystems = [] } = {}) {
	if (APPLIANCE_SUBTYPES.includes(cab.subtype) && !isCarcassCabinet(cab)) return [];
	const carcassName = cab.carcassMaterialName || cab.material || "Carcass";
	const frontName = cab.frontMaterialName || "Front";
	const base = {
		cabinetId: cab.id,
		badge,
		cabinet: cab.label || cab.subtype || ""
	};
	let partErrors = [];
	const piece = (code, name, length, width, thickness, kind, sku, materialName, grainLocked, edgeBanding, part = null) => ({
		...base,
		id: idFor(code),
		code,
		name,
		label: bilingualPartName(name),
		length,
		width,
		thickness,
		kind,
		sku: typeof sku === "string" ? sku.trim() || null : sku ?? null,
		materialName,
		grainLocked,
		edgeBanding,
		part,
		errors: part ? partErrors.filter((e) => e.startsWith(`${part.id} `) || e.startsWith(`${part.id}:`)) : []
	});
	if (!isCarcassCabinet(cab)) {
		const out = [];
		const dims = nonCarcassPieceDims(cab);
		const fb = flatPieceEdgeBanding(cab, frontName);
		if (dims.width > 0 && dims.depth > 0) out.push(piece(FLAT_CODES[cab.subtype] || "PC", cab.subtype || "Piece", dims.width, dims.depth, dims.thickness || 18, "front", cab.frontMaterialCode, frontName, true, Object.keys(fb).length ? fb : NONE));
		if (cab.subtype === "Filler") {
			const cleat = fillerCleatDims(cab);
			if (cleat.width > 0) out.push(piece("CL", "Filler Fixing Cleat", cleat.width, cleat.depth, cleat.thickness, "carcass", cab.carcassMaterialCode || kitchenCarcassSku, carcassName, false, {
				...NONE,
				R: frontName
			}));
		}
		return out;
	}
	const config = {
		...cabinetConfig(cab),
		hingeSide: cab.hingeSide,
		blindSide: cab.blindSide,
		shelfHeights: cab.shelfHeights,
		constructionSettings,
		ledStripInterior: !!cab.ledStripInterior,
		ledStripShelves: !!cab.ledStripShelves,
		drawerSystemSpec: drawerSystems.find((s) => s.name === cab.drawerSystem) || void 0
	};
	let built;
	try {
		built = buildMachining(config);
	} catch {
		return [];
	}
	const { parts, result } = built;
	partErrors = built.errors;
	const panelFor = (name) => result.panels.find((p) => p.name === name);
	const out = parts.map((part) => {
		const code = partCode(part.id);
		if (part.source === "Door" || part.source === "Drawer front") return piece(code, part.source === "Door" ? "Door" : "Drawer Front", part.length, part.width, part.thickness, "front", cab.frontMaterialCode, frontName, true, allRound(frontName), part);
		const p = panelFor(part.source);
		const eb = panelEdgeBanding(p, null, null, carcassName, frontName, cab.doorStyle);
		if (cab.subtype === "Blind" && p.name.startsWith("Blind")) {
			const made = pieceFor(p, eb);
			made.note = blindSideNote(cab.blindSide);
			return made;
		}
		return pieceFor(p, eb);
		function pieceFor(p, eb) {
			if (isBackPanel(p)) return piece(code, p.name, part.length, part.width, p.thickness, "back", p.materialCode, p.materialCode || `HDF ${p.thickness}mm`, false, eb, part);
			if (panelFace(p) === "front") return piece(code, p.name, part.length, part.width, part.thickness, "front", cab.frontMaterialCode, frontName, true, eb, part);
			return piece(code, p.name, part.length, part.width, part.thickness, "carcass", cab.carcassMaterialCode, carcassName, false, eb, part);
		}
	});
	const box = result.drawerBox;
	const drawerMats = resolveDrawerMaterials();
	if (box?.parts_per_drawer) for (let n = 1; n <= (box.count || 1); n++) {
		box.parts_per_drawer.forEach((dp) => {
			const codes = DRAWER_CODES[dp.role] || Array.from({ length: dp.qty }, (_, k) => `P${k + 1}`);
			const company = dp.role === "bottom" ? drawerMats.bottom : drawerMats.box;
			const mat = dp.thickness && dp.thickness !== company.thickness ? {
				materialCode: null,
				thickness: dp.thickness
			} : company;
			for (let k = 0; k < dp.qty; k++) out.push(piece(`DB${n}-${codes[k] || `P${k + 1}`}`, dp.name, dp.width, dp.depth, mat.thickness, "drawer", mat.materialCode, mat.materialCode || `${dp.role === "bottom" ? "Drawer bottom" : "Drawer box"} ${mat.thickness}mm`, false, NONE));
		});
		if (box.integrated_front) {
			const back = metalSidedBack(cab, result, n, drawerSystems);
			if (back.error) out[out.length - 1].errors.push(back.error);
			else {
				const mat = drawerMats.box.thickness === back.thickness ? drawerMats.box : { materialCode: null };
				out.push(piece(`DB${n}-BK`, "Drawer back", back.width, back.height, back.thickness, "drawer", mat.materialCode, mat.materialCode || `Drawer back ${back.thickness}mm`, false, NONE));
			}
		}
	}
	return out;
}
function metalSidedBack(cab, result, n, drawerSystems) {
	const sys = drawerSystemFor(cab.drawerSystem, drawerSystems.length ? drawerSystems : null);
	const size = result.drawerFronts[n - 1]?.runnerSize === "C" ? "c" : "m";
	const num = (v) => v === null || v === void 0 || v === "" ? NaN : Number(v);
	const deduction = num(sys?.back_width_deduction), height = num(sys?.[`back_height_${size}`]), thickness = num(sys?.back_thickness);
	if (![
		deduction,
		height,
		thickness
	].every((v) => Number.isFinite(v) && v > 0)) return { error: `no drawer back cut: set the back sizes for ${cab.drawerSystem || "this drawer system"} (height class ${size.toUpperCase()}) in the Materials Catalog` };
	return {
		width: Math.round((Number(cab.width) - 36 - deduction) * 10) / 10,
		height,
		thickness
	};
}
function blindSideNote(blindSide) {
	return blindSide === "right" ? "Blind side RIGHT / الجهة العمياء يمين" : "Blind side LEFT / الجهة العمياء يسار";
}
//#endregion
//#region src/features/library/pricing.js
var round2$2 = (n) => Math.round(n * 100) / 100;
function placedItemLines(items, { proposalOnly = false } = {}) {
	const lines = /* @__PURE__ */ new Map();
	for (const it of items || []) {
		const s = it.snapshot || {};
		const unitPrice = Number(s.unit_price) || 0;
		if (proposalOnly && (!it.inProposal || unitPrice <= 0)) continue;
		const key = `${it.modelId ?? s.file}|${s.name}|${unitPrice}|${proposalOnly ? "" : it.inProposal ? 1 : 0}`;
		if (!lines.has(key)) lines.set(key, {
			key,
			modelId: it.modelId ?? null,
			name: s.name || "",
			brand: s.brand || "",
			category: s.category || "",
			kind: s.kind || "",
			size: `${s.width_mm}×${s.height_mm}×${s.depth_mm}`,
			unitPrice,
			qty: 0,
			total: 0,
			inProposal: !!it.inProposal
		});
		const line = lines.get(key);
		line.qty += 1;
		line.total = round2$2(line.qty * unitPrice);
	}
	return [...lines.values()];
}
function proposalItemLines(items) {
	return placedItemLines(items, { proposalOnly: true });
}
function itemsSubtotal(lines) {
	return round2$2(lines.reduce((s, l) => s + l.total, 0));
}
//#endregion
//#region src/features/kitchen_planner/countertopOverhang.js
var CT_OVERHANG_DEFAULTS = {
	front: 40,
	back: 0,
	left: 20,
	right: 20
};
function countertopOverhang(cab) {
	const o = cab && cab.ctOverhang || {};
	const pick = (k) => {
		const v = Number(o[k]);
		return o[k] !== "" && o[k] != null && Number.isFinite(v) && v >= 0 ? v : CT_OVERHANG_DEFAULTS[k];
	};
	return {
		front: pick("front"),
		back: pick("back"),
		left: pick("left"),
		right: pick("right")
	};
}
function countertopRunMm(cab) {
	const o = countertopOverhang(cab);
	const extraW = Math.max(0, o.left - CT_OVERHANG_DEFAULTS.left) + Math.max(0, o.right - CT_OVERHANG_DEFAULTS.right);
	const depth = Number(cab.depth) || 560;
	const stdD = depth + CT_OVERHANG_DEFAULTS.front + CT_OVERHANG_DEFAULTS.back;
	const factor = Math.max(1, (depth + o.front + o.back) / stdD);
	return (cab.width + extraW) * factor;
}
//#endregion
//#region src/features/kitchen_planner/productionPricing.js
var ASSEMBLY_CATEGORIES = [
	"base",
	"wall",
	"tall",
	"drawer"
];
var DEFAULT_PRODUCTION_PRICING = {
	board_rates: [{
		width: 1220,
		height: 2440,
		rate: 6
	}, {
		width: 2800,
		height: 2100,
		rate: 10
	}],
	fallback_rate_m2: 2,
	waste_pct: 10,
	assembly_cab: 7,
	category_multipliers: {
		base: 1,
		wall: 1,
		tall: 1,
		drawer: 1
	},
	overhead_pct: 0,
	cnc_rate_hour: 30,
	cnc_cut_feed_m_min: 5,
	cnc_groove_feed_m_min: 3
};
var DEFAULT_BOARD = {
	width: 2440,
	height: 1220
};
var num = (v, fallback) => {
	const n = Number(v);
	return v !== null && v !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};
function normalizeProductionPricing(raw) {
	const d = DEFAULT_PRODUCTION_PRICING;
	const r = raw && typeof raw === "object" ? raw : {};
	const board_rates = Array.isArray(r.board_rates) ? r.board_rates.map((x) => ({
		width: num(x?.width, 0),
		height: num(x?.height, 0),
		rate: num(x?.rate, 0)
	})) : d.board_rates.map((x) => ({ ...x }));
	const category_multipliers = {};
	ASSEMBLY_CATEGORIES.forEach((c) => {
		category_multipliers[c] = num(r.category_multipliers?.[c], 1);
	});
	return {
		board_rates,
		fallback_rate_m2: num(r.fallback_rate_m2, d.fallback_rate_m2),
		waste_pct: num(r.waste_pct, d.waste_pct),
		assembly_cab: num(r.assembly_cab, d.assembly_cab),
		category_multipliers,
		overhead_pct: num(r.overhead_pct, d.overhead_pct),
		cnc_rate_hour: num(r.cnc_rate_hour, d.cnc_rate_hour),
		cnc_cut_feed_m_min: num(r.cnc_cut_feed_m_min, d.cnc_cut_feed_m_min) || d.cnc_cut_feed_m_min,
		cnc_groove_feed_m_min: num(r.cnc_groove_feed_m_min, d.cnc_groove_feed_m_min) || d.cnc_groove_feed_m_min
	};
}
var sameSize = (a, b) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 || Math.abs(a.width - b.height) < 1 && Math.abs(a.height - b.width) < 1;
function boardRate(width, height, pricing) {
	const p = normalizeProductionPricing(pricing);
	const hit = p.board_rates.find((r) => r.width > 0 && r.height > 0 && sameSize(r, {
		width,
		height
	}));
	if (hit) return {
		rate: hit.rate,
		fromTable: true,
		size: {
			width: hit.width,
			height: hit.height
		}
	};
	return {
		rate: p.fallback_rate_m2 * width * height / 1e6,
		fromTable: false,
		size: {
			width,
			height
		}
	};
}
function boardSizeFor(code, materialsMap = {}) {
	const mat = code ? materialsMap[code] : null;
	const w = Number(mat?.board_width), h = Number(mat?.board_height);
	return w > 0 && h > 0 ? {
		width: w,
		height: h
	} : { ...DEFAULT_BOARD };
}
function wastePctFor(code, materialsMap = {}, defaultPct = 0) {
	const v = code ? materialsMap[code]?.waste_pct : null;
	const n = v === null || v === void 0 || v === "" ? NaN : Number(v);
	return Number.isFinite(n) && n >= 0 ? n : defaultPct;
}
function boardsNeeded(partM2, board, wastePct) {
	const boardM2 = board.width * board.height / 1e6;
	if (!(partM2 > 0) || !(boardM2 > 0)) return 0;
	return Math.ceil(partM2 * (1 + wastePct / 100) / boardM2 - 1e-9);
}
function cuttingCost(cutAreas, materialsMap, pricing, sheetUsage = []) {
	const p = normalizeProductionPricing(pricing);
	const actual = /* @__PURE__ */ new Map();
	for (const u of sheetUsage || []) {
		const sheets = Number(u.sheets);
		if (!u.material_sku || !(sheets > 0)) continue;
		if (!actual.has(u.material_sku)) actual.set(u.material_sku, []);
		actual.get(u.material_sku).push({
			width: Number(u.width),
			height: Number(u.height),
			sheets
		});
	}
	const rows = [];
	const push = (code, label, board, boards, source, m2 = null) => {
		if (!(boards > 0)) return;
		const { rate, fromTable, size } = boardRate(board.width, board.height, p);
		rows.push({
			code,
			label,
			board: size,
			boards,
			rate,
			fromTable,
			cost: boards * rate,
			source,
			m2
		});
	};
	for (const [key, area] of Object.entries(cutAreas || {})) {
		if (area.code && actual.has(area.code)) continue;
		const board = boardSizeFor(area.code, materialsMap);
		push(area.code || null, area.label || key, board, boardsNeeded(area.m2, board, wastePctFor(area.code, materialsMap, p.waste_pct)), "estimate", area.m2);
	}
	for (const [sku, sizes] of actual) {
		const label = materialsMap[sku]?.name || sku;
		sizes.forEach((s) => push(sku, label, {
			width: s.width,
			height: s.height
		}, s.sheets, "cutting_job"));
	}
	const bySizeMap = /* @__PURE__ */ new Map();
	rows.forEach((r) => {
		const k = `${Math.min(r.board.width, r.board.height)}x${Math.max(r.board.width, r.board.height)}@${r.rate}`;
		const e = bySizeMap.get(k) || {
			board: r.board,
			rate: r.rate,
			fromTable: r.fromTable,
			boards: 0,
			cost: 0,
			materials: []
		};
		e.boards += r.boards;
		e.cost += r.cost;
		e.materials.push({
			label: r.label,
			boards: r.boards,
			source: r.source
		});
		bySizeMap.set(k, e);
	});
	return {
		rows,
		bySize: [...bySizeMap.values()],
		total: round2$1(rows.reduce((s, r) => s + r.cost, 0)),
		boards: rows.reduce((s, r) => s + r.boards, 0)
	};
}
function assemblyCategory(cab) {
	if (/drawer|drw/i.test(cab.subtype || "")) return "drawer";
	if (cab.category === "tall") return "tall";
	if (cab.category === "wall") return "wall";
	return "base";
}
function assemblyCost(cabinets, pricing) {
	const p = normalizeProductionPricing(pricing);
	const counts = {};
	cabinets.forEach((c) => {
		const k = assemblyCategory(c);
		counts[k] = (counts[k] || 0) + 1;
	});
	const rows = ASSEMBLY_CATEGORIES.filter((k) => counts[k]).map((k) => {
		const multiplier = p.category_multipliers[k];
		const rate = p.assembly_cab * multiplier;
		return {
			category: k,
			count: counts[k],
			multiplier,
			rate,
			cost: round2$1(counts[k] * rate)
		};
	});
	return {
		rows,
		count: cabinets.length,
		rate: p.assembly_cab,
		total: round2$1(rows.reduce((s, r) => s + r.cost, 0))
	};
}
function round2$1(n) {
	return Math.round(n * 100) / 100;
}
//#endregion
//#region src/features/unitPanels/pricing.js
var FRONT_KINDS = /* @__PURE__ */ new Set([
	"door",
	"drawerFront",
	"panel",
	"front"
]);
var round3 = (v) => Math.round(v * 1e3) / 1e3;
function machiningMinutes(cutLength, grooveLength, production) {
	return cutLength / 1e3 / production.cnc_cut_feed_m_min + grooveLength / 1e3 / production.cnc_groove_feed_m_min;
}
function panelEdits(panels, state) {
	const byRole = new Map(panels.map((p) => [p.role, p]));
	return Object.entries(state.applied).map(([role, ov]) => {
		const panel = byRole.get(role);
		const m = shapeMetrics(ov);
		return {
			role,
			face: FRONT_KINDS.has(panel.kind) ? "front" : "carcass",
			rectM2: panel.length * panel.width / 1e6,
			shapedM2: m.areaM2,
			cutLength: m.cutLength,
			grooveLength: m.grooveLength,
			grooveCount: m.grooveCount
		};
	});
}
function editsCost(edits, { rateFor, production }) {
	let areaCost = 0;
	let areaDelta = 0;
	let cut = 0;
	let groove = 0;
	edits.forEach((e) => {
		const { rate, wastePct = 0 } = rateFor(e.face);
		const delta = e.shapedM2 - e.rectM2;
		areaDelta += delta;
		areaCost += delta * (1 + wastePct / 100) * rate;
		cut += e.cutLength;
		groove += e.grooveLength;
	});
	const minutes = machiningMinutes(cut, groove, production);
	const machiningCost = minutes / 60 * production.cnc_rate_hour;
	return {
		areaDelta,
		areaCost: round3(areaCost),
		minutes,
		machiningCost: round3(machiningCost),
		cut,
		groove
	};
}
function withEditedPanels(pricing, edits, { rateFor, production, t }) {
	if (!edits.length || !pricing || !Number.isFinite(pricing.total)) return pricing;
	const c = editsCost(edits, {
		rateFor,
		production
	});
	const breakdown = [...pricing.breakdown];
	if (Math.abs(c.areaDelta) > 1e-9) breakdown.push({
		label: t("unitPanels.priceShapedArea", { count: edits.length }),
		qty: `${c.areaDelta.toFixed(3)} ${t("proposalTab.unitM2")}`,
		unit: "",
		cost: c.areaCost
	});
	if (c.minutes > 0) breakdown.push({
		label: t("unitPanels.priceMachining", {
			cut: (c.cut / 1e3).toFixed(2),
			groove: (c.groove / 1e3).toFixed(2)
		}),
		qty: `${c.minutes.toFixed(1)} ${t("unitPanels.minutes")}`,
		unit: production.cnc_rate_hour,
		cost: c.machiningCost
	});
	const materialCost = Math.round((pricing.materialCost + c.areaCost) * 100) / 100;
	const total = Math.round((pricing.total + c.areaCost + c.machiningCost) * 100) / 100;
	return {
		...pricing,
		breakdown,
		materialCost,
		machiningCost: c.machiningCost,
		total
	};
}
function kitchenEdits(cab) {
	if (!hasOverrides(cab)) return [];
	const panels = kitchenUnitPanels(cab);
	return panelEdits(panels, unitOverrideState(cab, panels));
}
//#endregion
//#region src/features/kitchen_planner/pricingEngine.js
var DEFAULT_PRICES = {
	sheet18_m2: 12,
	sheet18_ply_m2: 18,
	sheet18_mdf_m2: 14,
	hdf8_m2: 4.5,
	glass_m2: 18,
	glass_door_m2: 60,
	board12_m2: 13,
	worktop_m2: 45,
	drawer_runner_pc: 8,
	edge_banding_m: .25,
	hinge_pc: 1.2,
	leg_pc: .8,
	hanging_rail_m: 6,
	hanging_bracket_pc: 2.5,
	confirmat_pc: .1,
	dowel_pc: .05,
	back_screw_pc: .05,
	handle_pc: 3.5,
	soft_close_pc: 2,
	vent_grille_pc: 3.55,
	led_strip_m: 8,
	skirting_pvc_m: 3.5,
	skirting_elbow_pc: 1.5,
	countertop_lm: 85,
	electric_point: 25,
	delivery: 30,
	installation_cab: 8
};
var ZERO_COST = {
	materialCost: 0,
	hardwareCost: 0,
	total: 0,
	breakdown: [],
	cutParts: []
};
var cutPart = (code, genericKey, m2) => ({
	code: code || null,
	genericKey,
	m2
});
function boardRow(label, netM2, unit, wastePct, t) {
	const grossM2 = netM2 * (1 + wastePct / 100);
	const cost = parseFloat((grossM2 * unit).toFixed(3));
	return {
		cost,
		row: {
			label: wastePct > 0 && netM2 > 0 ? `${label} · ${t("proposalTab.plusWaste", {
				net: netM2.toFixed(3),
				pct: +wastePct.toFixed(2)
			})}` : label,
			qty: grossM2.toFixed(3) + " " + t("proposalTab.unitM2"),
			unit,
			cost
		}
	};
}
function boardMatKey(material) {
	return material?.toLowerCase().includes("plywood") ? "sheet18_ply_m2" : material?.toLowerCase().includes("mdf") ? "sheet18_mdf_m2" : "sheet18_m2";
}
var COUNTERTOP_DEPTH_MM = 600;
function catalogPrice(code, materialsMap) {
	const mat = code ? materialsMap[code] : null;
	if (!mat || mat.price_per_board == null || mat.price_per_board === "") return {
		mat,
		price: null,
		unit: null
	};
	const price = Number(mat.price_per_board);
	return {
		mat,
		price: Number.isFinite(price) && price > 0 ? price : null,
		unit: mat.price_unit || "board"
	};
}
function hasCatalogPrice(mat) {
	if (!mat) return false;
	const { price, unit } = catalogPrice(mat.sku, { [mat.sku]: mat });
	if (price == null) return false;
	return unit !== "board" || mat.board_width > 0 && mat.board_height > 0;
}
function materialPricePerM2(code, materialsMap, prices, fallbackType, fallbackKey = null) {
	const { mat, price, unit } = catalogPrice(code, materialsMap);
	if (price != null) {
		if (unit === "m2") return price;
		if (unit === "lm") return price / (COUNTERTOP_DEPTH_MM / 1e3);
		if (mat.board_width && mat.board_height) {
			const boardM2 = mat.board_width * mat.board_height / 1e6;
			if (boardM2 > 0) return price / boardM2;
		}
	}
	return prices[fallbackKey || boardMatKey(mat?.core_material || fallbackType)];
}
function materialPricePerLm(code, materialsMap, fallback) {
	const { mat, price, unit } = catalogPrice(code, materialsMap);
	if (price != null) {
		if (unit === "lm") return price;
		if (unit === "m2") return price * (COUNTERTOP_DEPTH_MM / 1e3);
		if (mat.board_width) {
			const lm = price / (Math.max(1, Math.floor((mat.board_height || COUNTERTOP_DEPTH_MM) / COUNTERTOP_DEPTH_MM)) * mat.board_width / 1e3);
			if (Number.isFinite(lm) && lm > 0) return lm;
		}
	}
	return fallback;
}
function hasCountertop(cab) {
	const isBase = cab.category === "base" || cab.category === "vanity" || cab.category === "corner" || cab.subtype === "Freestanding Dishwasher";
	const isShelf = cab.subtype === "Shelf" || cab.subtype === "Open Shelf" || cab.subtype === "Filler" || cab.subtype === "Panel" || cab.subtype === "Toe Kick";
	return isBase && !isShelf || cab.subtype === "Filler" && cab.height === cab.baseHeight;
}
function priceFlatPiece(cab, prices, materialsMap, t, wasteDefault = 0) {
	const { width, depth } = nonCarcassPieceDims(cab);
	const pricePerM2 = materialPricePerM2(cab.frontMaterialCode, materialsMap, prices, cab.material);
	const m2 = width * depth / 1e6;
	const piece = boardRow(t("proposalTab.breakdownPieceBoard"), m2, pricePerM2, wastePctFor(cab.frontMaterialCode, materialsMap, wasteDefault), t);
	const boardCost = piece.cost;
	const breakdown = [piece.row];
	let materialCost = boardCost;
	const cutParts = [cutPart(cab.frontMaterialCode, boardMatKey(cab.material), m2)];
	if (Object.keys(flatPieceEdgeBanding(cab)).length > 0) {
		const pieceEbM = 2 * (width + depth) / 1e3;
		const pieceEbCost = parseFloat((pieceEbM * prices.edge_banding_m).toFixed(3));
		breakdown.push({
			label: t("proposalTab.breakdownEdgeBand"),
			qty: pieceEbM.toFixed(2) + " " + t("proposalTab.unitM"),
			unit: prices.edge_banding_m,
			cost: pieceEbCost
		});
		materialCost = parseFloat((materialCost + pieceEbCost).toFixed(3));
	}
	if (cab.subtype === "Filler") {
		const cleat = fillerCleatDims(cab);
		const cleatPricePerM2 = materialPricePerM2(cab.carcassMaterialCode, materialsMap, prices, cab.material);
		const cleatM2 = cleat.width * cleat.depth / 1e6;
		const cleatLine = boardRow(t("proposalTab.breakdownFillerCleatBoard"), cleatM2, cleatPricePerM2, wastePctFor(cab.carcassMaterialCode, materialsMap, wasteDefault), t);
		const cleatCost = cleatLine.cost;
		const ebLengthM = cleat.width / 1e3;
		const ebCost = parseFloat((ebLengthM * prices.edge_banding_m).toFixed(3));
		breakdown.push(cleatLine.row, {
			label: t("proposalTab.breakdownFillerCleatEdge"),
			qty: ebLengthM.toFixed(2) + " " + t("proposalTab.unitM"),
			unit: prices.edge_banding_m,
			cost: ebCost
		});
		materialCost = parseFloat((materialCost + cleatCost + ebCost).toFixed(3));
		cutParts.push(cutPart(cab.carcassMaterialCode, boardMatKey(cab.material), cleatM2));
	}
	return {
		materialCost,
		hardwareCost: 0,
		total: parseFloat(materialCost.toFixed(2)),
		breakdown,
		cutParts
	};
}
function priceDrawerBox(result, drawerSystemsCatalog, prices, t, materialsMap = {}, wasteDefault = 0) {
	if (!result.drawerBox || result.drawerFronts.length === 0) return {
		cost: 0,
		rows: [],
		cutParts: []
	};
	const rows = [];
	const cutParts = [];
	const box = result.drawerBox;
	const sysEntry = drawerSystemsCatalog.find((s) => s.name === box.system);
	const runnerSizes = result.hardware.runner_sizes;
	let runnerCost = 0;
	if (runnerSizes && (runnerSizes.M > 0 || runnerSizes.C > 0)) {
		const fallback = sysEntry?.price_per_set != null ? Number(sysEntry.price_per_set) : prices.drawer_runner_pc;
		const priceM = sysEntry?.price_per_set_m != null ? Number(sysEntry.price_per_set_m) : fallback;
		const priceC = sysEntry?.price_per_set_c != null ? Number(sysEntry.price_per_set_c) : fallback;
		if (runnerSizes.M > 0) {
			const mCost = parseFloat((priceM * runnerSizes.M).toFixed(3));
			rows.push({
				label: t("proposalTab.breakdownDrawerRunnersM", { system: box.system }),
				qty: runnerSizes.M + " " + t("proposalTab.unitPcs"),
				unit: priceM,
				cost: mCost
			});
			runnerCost += mCost;
		}
		if (runnerSizes.C > 0) {
			const cCost = parseFloat((priceC * runnerSizes.C).toFixed(3));
			rows.push({
				label: t("proposalTab.breakdownDrawerRunnersC", { system: box.system }),
				qty: runnerSizes.C + " " + t("proposalTab.unitPcs"),
				unit: priceC,
				cost: cCost
			});
			runnerCost += cCost;
		}
	} else {
		const perSet = sysEntry?.price_per_set != null ? Number(sysEntry.price_per_set) : prices.drawer_runner_pc;
		runnerCost = parseFloat((perSet * box.count).toFixed(3));
		rows.push({
			label: t("proposalTab.breakdownDrawerRunners", { system: box.system }),
			qty: box.count + " " + t("proposalTab.unitPcs"),
			unit: perSet,
			cost: runnerCost
		});
	}
	let cost = runnerCost;
	if (box.parts_per_drawer) {
		const drawerMats = resolveDrawerMaterials();
		box.parts_per_drawer.forEach((p) => {
			const m2 = p.width * p.depth * p.qty / 1e6 * box.count;
			cutParts.push(p.role === "bottom" || p.name.includes("HDF") ? cutPart(drawerMats.bottom.materialCode, "hdf8_m2", m2) : cutPart(drawerMats.box.materialCode, "board12_m2", m2));
		});
		const boardParts = box.parts_per_drawer.filter((p) => !p.name.includes("HDF"));
		const hdfParts = box.parts_per_drawer.filter((p) => p.name.includes("HDF"));
		if (boardParts.length > 0) {
			const m2_12 = boardParts.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6, 0) * box.count;
			const line = boardRow(t("proposalTab.breakdownDrawerBoxBoard"), m2_12, prices.board12_m2, wastePctFor(drawerMats.box.materialCode, materialsMap, wasteDefault), t);
			rows.push(line.row);
			cost += line.cost;
		}
		if (hdfParts.length > 0) {
			const m2_8 = hdfParts.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6, 0) * box.count;
			const line = boardRow(t("proposalTab.breakdownDrawerBoxHdf"), m2_8, prices.hdf8_m2, wastePctFor(drawerMats.bottom.materialCode, materialsMap, wasteDefault), t);
			rows.push(line.row);
			cost += line.cost;
		}
	}
	return {
		cost,
		rows,
		cutParts
	};
}
function priceCabinet(cab, prices, materialsMap, drawerSystemsCatalog, t, wasteDefault = 0) {
	if (!isCarcassCabinet(cab)) {
		if (APPLIANCE_SUBTYPES.includes(cab.subtype)) return ZERO_COST;
		return priceFlatPiece(cab, prices, materialsMap, t, wasteDefault);
	}
	let result;
	try {
		result = calculateCabinet(cabinetConfig(cab));
	} catch {
		return ZERO_COST;
	}
	const breakdown = [];
	const carcassPricePerM2 = materialPricePerM2(cab.carcassMaterialCode, materialsMap, prices, cab.material);
	const frontPricePerM2 = materialPricePerM2(cab.frontMaterialCode, materialsMap, prices, cab.material);
	const panels18 = result.panels.filter((p) => p.thickness === 18 && panelFace(p) === "carcass");
	const frontPanels18 = result.panels.filter((p) => p.thickness === 18 && panelFace(p) === "front");
	const panels8 = result.panels.filter(isBackPanel);
	const m2_18 = panels18.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6, 0);
	const m2_8 = panels8.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6, 0);
	const frontPanelM2 = frontPanels18.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6, 0);
	const woodDoors = result.doors.filter((d) => !d.glassDoor);
	const glassDoors = result.doors.filter((d) => d.glassDoor);
	const doorM2 = woodDoors.reduce((s, d) => s + d.width * d.height / 1e6, 0);
	const drawerFrontM2 = result.drawerFronts.reduce((s, d) => s + d.width * d.height / 1e6, 0);
	const carcassLine = boardRow(t("proposalTab.breakdownCarcassBoard"), m2_18, carcassPricePerM2, wastePctFor(cab.carcassMaterialCode, materialsMap, wasteDefault), t);
	const frontLine = boardRow(t("proposalTab.breakdownDoorPanel"), doorM2 + drawerFrontM2 + frontPanelM2, frontPricePerM2, wastePctFor(cab.frontMaterialCode, materialsMap, wasteDefault), t);
	const boardCost = carcassLine.cost;
	const doorMatCost = frontLine.cost;
	const hdfGrossM2 = panels8.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6 * (1 + wastePctFor(p.materialCode, materialsMap, wasteDefault) / 100), 0);
	const hdfCost = parseFloat(panels8.reduce((s, p) => s + p.width * p.depth * p.qty / 1e6 * (1 + wastePctFor(p.materialCode, materialsMap, wasteDefault) / 100) * materialPricePerM2(p.materialCode, materialsMap, prices, "hdf", "hdf8_m2"), 0).toFixed(3));
	const hdfUnit = hdfGrossM2 > 0 ? parseFloat((hdfCost / hdfGrossM2).toFixed(3)) : prices.hdf8_m2;
	const hdfWastePct = m2_8 > 0 ? (hdfGrossM2 / m2_8 - 1) * 100 : 0;
	const hdfLine = boardRow(t("proposalTab.breakdownHdf8"), m2_8, hdfUnit, hdfWastePct, t);
	const edgeRows = Object.entries(edgeBandingByMaterialMm(result, cab.doorStyle, cab.carcassMaterialName || cab.carcassColor || "Carcass", cab.frontMaterialName || cab.frontColor || "Front")).map(([mat, mm]) => ({
		mat,
		m: mm / 1e3,
		cost: parseFloat((mm / 1e3 * prices.edge_banding_m).toFixed(3))
	}));
	const edgeCost = edgeRows.reduce((s, r) => s + r.cost, 0);
	const { cost: drawerBoxCost, rows: drawerBoxRows, cutParts: drawerCutParts } = priceDrawerBox(result, drawerSystemsCatalog, prices, t, materialsMap, wasteDefault);
	const cutParts = [
		cutPart(cab.carcassMaterialCode, boardMatKey(cab.material), m2_18),
		cutPart(cab.frontMaterialCode, boardMatKey(cab.material), doorM2 + drawerFrontM2 + frontPanelM2),
		...panels8.map((p) => cutPart(p.materialCode, "hdf8_m2", p.width * p.depth * p.qty / 1e6)),
		...drawerCutParts
	];
	const glass = glassShelfSpec(cab);
	const glassM2 = glass ? glass.qty * glass.width * glass.depth / 1e6 : 0;
	const glassPricePerM2 = materialPricePerM2(glass?.materialCode, materialsMap, { glass_m2: prices.glass_m2 ?? DEFAULT_PRICES.glass_m2 }, "glass", "glass_m2");
	const glassCost = parseFloat((glassM2 * glassPricePerM2).toFixed(3));
	const glassDoorM2 = glassDoors.reduce((s, d) => s + d.width * d.height / 1e6, 0);
	const glassDoorPricePerM2 = materialPricePerM2(getCompanyGlassDoor().materialCode, materialsMap, { glass_door_m2: prices.glass_door_m2 ?? DEFAULT_PRICES.glass_door_m2 }, "glass", "glass_door_m2");
	const glassDoorCost = parseFloat((glassDoorM2 * glassDoorPricePerM2).toFixed(3));
	const materialCost = boardCost + hdfCost + doorMatCost + edgeCost + drawerBoxCost + glassCost + glassDoorCost;
	breakdown.push(carcassLine.row);
	breakdown.push({
		...hdfLine.row,
		cost: hdfCost
	});
	breakdown.push(frontLine.row);
	edgeRows.forEach((r) => breakdown.push({
		label: `${t("proposalTab.breakdownEdgeBand")} · ${r.mat}`,
		qty: r.m.toFixed(2) + " " + t("proposalTab.unitM"),
		unit: prices.edge_banding_m,
		cost: r.cost
	}));
	drawerBoxRows.forEach((r) => breakdown.push(r));
	if (glassDoors.length) breakdown.push({
		label: t("proposalTab.breakdownGlassDoors", { count: glassDoors.length }),
		qty: glassDoorM2.toFixed(3) + " " + t("proposalTab.unitM2"),
		unit: glassDoorPricePerM2,
		cost: glassDoorCost
	});
	if (glass) breakdown.push({
		label: t("proposalTab.breakdownGlassShelves", { count: glass.qty }),
		qty: glassM2.toFixed(3) + " " + t("proposalTab.unitM2"),
		unit: glassPricePerM2,
		cost: glassCost
	});
	const h = result.hardware;
	const hingeCost = parseFloat(((h.hinges || 0) * prices.hinge_pc).toFixed(3));
	const legCost = parseFloat(((h.legs || 0) * prices.leg_pc).toFixed(3));
	const confirmCost = parseFloat(((h.confirmats || 0) * prices.confirmat_pc).toFixed(3));
	const dowelCost = parseFloat(((h.dowels || 0) * prices.dowel_pc).toFixed(3));
	const screwCost = parseFloat(((h.back_screws || 0) * prices.back_screw_pc).toFixed(3));
	const handleCost = parseFloat(((h.handles || 0) * prices.handle_pc).toFixed(3));
	const softCost = parseFloat(((h.tip_on || 0) * prices.soft_close_pc).toFixed(3));
	const grillePrice = prices.vent_grille_pc ?? DEFAULT_PRICES.vent_grille_pc;
	const grilleCost = parseFloat(((h.vent_grilles || 0) * grillePrice).toFixed(3));
	const railPrice = prices.hanging_rail_m ?? DEFAULT_PRICES.hanging_rail_m;
	const bracketPrice = prices.hanging_bracket_pc ?? DEFAULT_PRICES.hanging_bracket_pc;
	const railCost = parseFloat(((h.hanging_rail_m || 0) * railPrice).toFixed(3));
	const bracketCost = parseFloat(((h.hanging_brackets || 0) * bracketPrice).toFixed(3));
	const ledM = ledStripMetersFor(cab);
	const ledPrice = prices.led_strip_m ?? DEFAULT_PRICES.led_strip_m;
	const ledCost = parseFloat((ledM * ledPrice).toFixed(3));
	const acc = accessoryCost(cab, { materialsMap });
	const hardwareCost = hingeCost + legCost + confirmCost + dowelCost + screwCost + handleCost + softCost + grilleCost + ledCost + railCost + bracketCost + acc.total;
	breakdown.push({
		label: t("proposalTab.breakdownHinges"),
		qty: (h.hinges || 0) + " " + t("proposalTab.unitPcs"),
		unit: prices.hinge_pc,
		cost: hingeCost
	});
	breakdown.push({
		label: t("proposalTab.breakdownLegs"),
		qty: (h.legs || 0) + " " + t("proposalTab.unitPcs"),
		unit: prices.leg_pc,
		cost: legCost
	});
	breakdown.push({
		label: t("proposalTab.breakdownConfirmats"),
		qty: (h.confirmats || 0) + " " + t("proposalTab.unitPcs"),
		unit: prices.confirmat_pc,
		cost: confirmCost
	});
	breakdown.push({
		label: t("proposalTab.breakdownHandles"),
		qty: (h.handles || 0) + " " + t("proposalTab.unitPcs"),
		unit: prices.handle_pc,
		cost: handleCost
	});
	if (h.hanging_brackets) {
		breakdown.push({
			label: t("proposalTab.breakdownHangingRail"),
			qty: (h.hanging_rail_m || 0).toFixed(2) + " " + t("proposalTab.unitM"),
			unit: railPrice,
			cost: railCost
		});
		breakdown.push({
			label: t("proposalTab.breakdownHangingBrackets"),
			qty: h.hanging_brackets + " " + t("proposalTab.unitPcs"),
			unit: bracketPrice,
			cost: bracketCost
		});
	}
	if (ledM > 0) breakdown.push({
		label: t("proposalTab.breakdownLedStrip"),
		qty: ledM.toFixed(2) + " " + t("proposalTab.unitM"),
		unit: ledPrice,
		cost: ledCost
	});
	if (h.vent_grilles) breakdown.push({
		label: t("proposalTab.breakdownVentGrilles"),
		qty: h.vent_grilles + " " + t("proposalTab.unitPcs"),
		unit: grillePrice,
		cost: grilleCost
	});
	acc.rows.forEach((r) => breakdown.push({
		label: r.unpriced ? `${r.name} (${t("accessories.noPrice")})` : r.name,
		qty: r.qty + " " + t("accessories.sets"),
		unit: r.unit,
		cost: r.cost
	}));
	let total = parseFloat((materialCost + hardwareCost).toFixed(2));
	if (!Number.isFinite(total)) return ZERO_COST;
	return {
		materialCost: parseFloat(materialCost.toFixed(2)),
		hardwareCost: parseFloat(hardwareCost.toFixed(2)),
		total,
		breakdown,
		cutParts,
		assembled: true
	};
}
var GENERIC_BOARD_LABEL = {
	sheet18_m2: "proposalTab.particleboard18",
	sheet18_ply_m2: "proposalTab.plywood18",
	sheet18_mdf_m2: "proposalTab.mdf18",
	hdf8_m2: "proposalTab.hdf8",
	board12_m2: "proposalTab.board12"
};
function cutAreasByMaterial(pricedCabinets, materialsMap, t) {
	const areas = {};
	pricedCabinets.forEach((c) => (c.pricing.cutParts || []).forEach((p) => {
		if (!(p.m2 > 0)) return;
		const key = p.code || `generic:${p.genericKey}`;
		const label = p.code ? materialsMap[p.code]?.name || p.code : t(GENERIC_BOARD_LABEL[p.genericKey] || "proposalTab.particleboard18");
		if (!areas[key]) areas[key] = {
			code: p.code,
			label,
			m2: 0
		};
		areas[key].m2 += p.m2;
	}));
	return areas;
}
function allocateProductionServices(pricedCabinets, cutting, productionPricing, t) {
	const areaOf = (c) => (c.pricing.cutParts || []).reduce((s, p) => s + (p.m2 > 0 ? p.m2 : 0), 0);
	const areas = pricedCabinets.map(areaOf);
	const totalArea = areas.reduce((s, a) => s + a, 0);
	const shares = areas.map((a) => totalArea > 0 ? Math.round(cutting.total * a / totalArea * 100) / 100 : 0);
	if (totalArea > 0) {
		const remainder = Math.round((cutting.total - shares.reduce((s, v) => s + v, 0)) * 100) / 100;
		if (remainder !== 0) {
			const largest = areas.indexOf(Math.max(...areas));
			shares[largest] = Math.round((shares[largest] + remainder) * 100) / 100;
		}
	}
	const ratePerM2 = totalArea > 0 ? cutting.total / totalArea : 0;
	const cabinets = pricedCabinets.map((cab, i) => {
		const cuttingShare = shares[i];
		const assemblyCost = cab.pricing.assembled ? productionPricing.assembly_cab * productionPricing.category_multipliers[assemblyCategory(cab)] : 0;
		if (!(cuttingShare > 0) && !(assemblyCost > 0)) return {
			...cab,
			pricing: {
				...cab.pricing,
				cuttingCost: 0,
				assemblyCost: 0,
				productionCost: 0
			}
		};
		const breakdown = [...cab.pricing.breakdown];
		if (cuttingShare > 0) breakdown.push({
			label: t("proposalTab.breakdownCuttingShare"),
			qty: areas[i].toFixed(3) + " " + t("proposalTab.unitM2"),
			unit: ratePerM2,
			cost: cuttingShare
		});
		if (assemblyCost > 0) breakdown.push({
			label: t("proposalTab.breakdownAssembly"),
			qty: "1 " + t("proposalTab.unitPcs"),
			unit: assemblyCost,
			cost: assemblyCost
		});
		const productionCost = Math.round((cuttingShare + assemblyCost) * 100) / 100;
		return {
			...cab,
			pricing: {
				...cab.pricing,
				breakdown,
				cuttingCost: cuttingShare,
				assemblyCost,
				productionCost,
				total: Math.round((cab.pricing.total + productionCost) * 100) / 100
			}
		};
	});
	const allocated = shares.reduce((s, v) => s + v, 0);
	return {
		cabinets,
		unallocatedCutting: Math.round((cutting.total - allocated) * 100) / 100
	};
}
function computeProposalTotals({ cabinets, prices: savedPrices, margin = 30, extras = [], materialsMap = {}, drawerSystemsCatalog = [], countertopMat, backsplashLm = 0, backsplashHeight = 0, skirting = {}, skirtingHeight = 0, production, sheetUsage = [], discount = null, placedItems = [], countertopLm: countertopLmGiven = null, t }) {
	const prices = {
		...DEFAULT_PRICES,
		...savedPrices || {}
	};
	const productionPricing = normalizeProductionPricing(production);
	const badgeNums = cabinetBadges(cabinets);
	const baseCabinets = cabinets.map((cab) => {
		const pricing = priceCabinet(cab, prices, materialsMap, drawerSystemsCatalog, t, productionPricing.waste_pct);
		if (!cab.panelOverrides) return {
			...cab,
			num: badgeNums.get(cab.id),
			pricing
		};
		const rateFor = (face) => {
			const code = face === "front" ? cab.frontMaterialCode : cab.carcassMaterialCode;
			return {
				rate: materialPricePerM2(code, materialsMap, prices, cab.material),
				wastePct: wastePctFor(code, materialsMap, productionPricing.waste_pct)
			};
		};
		return {
			...cab,
			num: badgeNums.get(cab.id),
			pricing: withEditedPanels(pricing, kitchenEdits(cab), {
				rateFor,
				production: productionPricing,
				t
			})
		};
	});
	const cutting = cuttingCost(cutAreasByMaterial(baseCabinets, materialsMap, t), materialsMap, productionPricing, sheetUsage);
	const assembly = assemblyCost(baseCabinets.filter((c) => c.pricing.assembled), productionPricing);
	const { cabinets: pricedCabinets, unallocatedCutting } = allocateProductionServices(baseCabinets, cutting, productionPricing, t);
	const backsplashPricePerM2 = materialPricePerM2(countertopMat?.code, materialsMap, prices, null, "worktop_m2");
	const backsplashM2 = backsplashLm * (backsplashHeight / 1e3);
	const backsplashCost = parseFloat((backsplashM2 * backsplashPricePerM2).toFixed(2));
	const countertopLm = countertopLmGiven != null ? Number(countertopLmGiven) || 0 : cabinets.filter(hasCountertop).reduce((s, c) => s + countertopRunMm(c), 0) / 1e3;
	const countertopPricePerLm = materialPricePerLm(countertopMat?.code, materialsMap, prices.countertop_lm);
	const countertopCost = parseFloat((countertopLm * countertopPricePerLm).toFixed(2));
	const skirtingEntries = Object.entries(skirting || {});
	const isPvcSkirting = (k) => k.startsWith("pvc_");
	const skirtingPvcM = skirtingEntries.filter(([k]) => isPvcSkirting(k)).reduce((s, [, d]) => s + (d.meters || 0), 0);
	const skirtingElbows = skirtingEntries.filter(([k]) => isPvcSkirting(k)).reduce((s, [, d]) => s + (d.elbows || 0), 0);
	const skirtingCtM = skirtingEntries.filter(([k]) => !isPvcSkirting(k)).reduce((s, [, d]) => s + (d.meters || 0), 0);
	const skirtingLm = skirtingPvcM + skirtingCtM;
	const skirtingCost = parseFloat((skirtingPvcM * prices.skirting_pvc_m + skirtingElbows * prices.skirting_elbow_pc + skirtingCtM * (skirtingHeight / 1e3) * backsplashPricePerM2).toFixed(2));
	const cabinetsSubtotal = pricedCabinets.reduce((s, c) => s + c.pricing.total, 0);
	const extrasSubtotal = extras.reduce((s, e) => s + e.qty * e.unitPrice, 0);
	const itemLines = proposalItemLines(placedItems);
	const itemsSubtotal$1 = itemsSubtotal(itemLines);
	const costSubtotal = cabinetsSubtotal + unallocatedCutting + extrasSubtotal + itemsSubtotal$1 + backsplashCost + countertopCost + skirtingCost;
	const overheadPct = productionPricing.overhead_pct;
	const overheadAmount = costSubtotal * (overheadPct / 100);
	const marginBase = costSubtotal + overheadAmount;
	const marginAmount = marginBase * (margin / 100);
	const afterMargin = marginBase + marginAmount;
	const discountType = discount?.type === "amount" ? "amount" : "percent";
	const discountValue = Math.max(0, Number(discount?.value) || 0);
	const discountAmount = Math.min(afterMargin, discountType === "percent" ? afterMargin * Math.min(discountValue, 100) / 100 : discountValue);
	const afterDiscount = afterMargin - discountAmount;
	const vatAmount = afterDiscount * .16;
	return {
		pricedCabinets,
		backsplashM2,
		backsplashPricePerM2,
		backsplashCost,
		countertopLm,
		countertopPricePerLm,
		countertopCost,
		cutting,
		assembly,
		unallocatedCutting,
		skirtingLm,
		skirtingElbows,
		skirtingCost,
		cabinetsSubtotal,
		extrasSubtotal,
		itemLines,
		itemsSubtotal: itemsSubtotal$1,
		costSubtotal,
		overheadPct,
		overheadAmount,
		marginAmount,
		afterMargin,
		discountType,
		discountValue,
		discountAmount,
		afterDiscount,
		vatAmount,
		grandTotal: afterDiscount + vatAmount
	};
}
function pieceMaterialCost(pieces, { materialsMap = {}, prices: savedPrices, production } = {}) {
	const prices = {
		...DEFAULT_PRICES,
		...savedPrices || {}
	};
	const wasteDefault = normalizeProductionPricing(production).waste_pct;
	let total = 0;
	(pieces || []).forEach((p) => {
		const m2 = (Number(p.length) || 0) * (Number(p.width) || 0) / 1e6;
		if (!(m2 > 0)) return;
		const bottom = p.kind === "drawer" && /bottom/i.test(p.name || "");
		const fallbackKey = p.kind === "back" || bottom ? "hdf8_m2" : p.kind === "drawer" ? "board12_m2" : null;
		const rate = materialPricePerM2(p.sku, materialsMap, prices, "particleboard", fallbackKey) || 0;
		total += m2 * rate * (1 + wastePctFor(p.sku, materialsMap, wasteDefault) / 100);
	});
	return Math.round(total * 1e3) / 1e3;
}
//#endregion
//#region src/features/kitchen_planner/textureMap.js
function forceHttps(url) {
	if (!url) return url;
	return url.replace(/^http:\/\//i, "https://");
}
function textureMapFrom(materials) {
	const map = {};
	(materials || []).forEach((t) => {
		if (t?.sku) map[t.sku] = {
			...t,
			texture_image: forceHttps(t.texture_image)
		};
	});
	return map;
}
//#endregion
//#region src/features/kitchen_planner/cabinetLibrary.js
function buildLibrary(standardOrBaseHeight) {
	const std = standardOrBaseHeight && typeof standardOrBaseHeight === "object" ? standardOrBaseHeight : standardForBaseHeight(standardOrBaseHeight);
	const baseHeight = std.base_height_mm;
	const tallHeight = std.tall_height_mm;
	const wallHeights = std.wall_heights_mm;
	const defaultWallHeight = std.default_wall_height_mm;
	const hang = (h) => wallElevationFor(std, h);
	const wallElevation = hang(defaultWallHeight);
	const topLine = std.wall_mount === "top_line";
	const baseWidths = [
		200,
		300,
		400,
		500,
		600,
		700,
		800,
		900,
		1e3,
		1200
	];
	const wallWidths = [
		200,
		300,
		400,
		500,
		600,
		700,
		800,
		900
	];
	const tallWidths = [
		300,
		400,
		500,
		600,
		700,
		800,
		900,
		1e3
	];
	const vanityWidths = [
		450,
		600,
		750,
		900
	];
	const islandWidths = [
		600,
		700,
		800,
		900,
		1e3,
		1200
	];
	const base = [
		...baseWidths.map((w) => ({
			id: `base_std_${w}`,
			label: `Base ${w}`,
			subtype: "Standard",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_standard",
			category: "base"
		})),
		...baseWidths.map((w) => ({
			id: `base_glass_${w}`,
			label: `Glass ${w}`,
			subtype: "Glass Door",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "wall_glass",
			category: "base"
		})),
		...baseWidths.map((w) => ({
			id: `base_open_${w}`,
			label: `Open ${w}`,
			subtype: "Open Shelf",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "wall_open",
			category: "base"
		})),
		...baseWidths.filter((w) => w >= 400).map((w) => ({
			id: `base_sink_${w}`,
			label: `Sink ${w}`,
			subtype: "Sink",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_sink",
			category: "base"
		})),
		{
			id: "base_hob_oven_900",
			label: "Hob + Oven 900",
			subtype: "Hob + Oven",
			filterGroup: "Hob",
			width: 900,
			height: baseHeight,
			depth: 560,
			icon: "base_hob_oven",
			category: "base"
		},
		...[
			600,
			800,
			900
		].map((w) => ({
			id: `base_hob_drw_${w}`,
			label: `Hob Drawers ${w}`,
			subtype: "Drawers",
			hob: true,
			filterGroup: "Hob",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_hob_drawers",
			category: "base"
		})),
		...[
			600,
			800,
			900
		].map((w) => ({
			id: `base_hob_door_${w}`,
			label: `Hob Doors ${w}`,
			subtype: "Standard",
			hob: true,
			filterGroup: "Hob",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_hob_doors",
			category: "base"
		})),
		...[
			300,
			400,
			450,
			500,
			600
		].map((w) => ({
			id: `base_drw_${w}`,
			label: `Drawers ${w}`,
			subtype: "Drawers",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_drawers",
			category: "base"
		})),
		...[
			400,
			500,
			600,
			700,
			800
		].map((w) => ({
			id: `base_dd_${w}`,
			label: `2Drw+Door ${w}`,
			subtype: "2Drw+Door",
			width: w,
			height: baseHeight,
			depth: 560,
			icon: "base_drawer_door",
			category: "base"
		})),
		...islandWidths.map((w) => ({
			id: `base_isl_${w}`,
			label: `Island ${w}`,
			subtype: "Island",
			width: w,
			height: baseHeight,
			depth: 600,
			icon: "base_island",
			category: "base"
		})),
		{
			id: "base_blind_1000",
			label: "Blind 1000",
			subtype: "Blind",
			width: 1e3,
			height: baseHeight,
			depth: 560,
			icon: "corner_blind",
			category: "corner"
		},
		{
			id: "base_blind_1100",
			label: "Blind 1100",
			subtype: "Blind",
			width: 1100,
			height: baseHeight,
			depth: 560,
			icon: "corner_blind",
			category: "corner"
		},
		{
			id: "base_blind_1200",
			label: "Blind 1200",
			subtype: "Blind",
			width: 1200,
			height: baseHeight,
			depth: 560,
			icon: "corner_blind",
			category: "corner"
		}
	];
	const wall = wallWidths.flatMap((w) => wallHeights.flatMap((h) => [
		{
			id: `wall_std_${w}_${h}`,
			label: `Wall ${w}`,
			subtype: "Standard",
			width: w,
			height: h,
			depth: 300,
			icon: "wall_standard",
			category: "wall",
			wallHeight: h,
			elevation: hang(h),
			isDefaultHeight: h === defaultWallHeight
		},
		{
			id: `wall_open_${w}_${h}`,
			label: `Open ${w}`,
			subtype: "Open Shelf",
			width: w,
			height: h,
			depth: 300,
			icon: "wall_open",
			category: "wall",
			wallHeight: h,
			elevation: hang(h),
			isDefaultHeight: h === defaultWallHeight
		},
		{
			id: `wall_glass_${w}_${h}`,
			label: `Glass ${w}`,
			subtype: "Glass Door",
			width: w,
			height: h,
			depth: 300,
			icon: "wall_glass",
			category: "wall",
			wallHeight: h,
			elevation: hang(h),
			isDefaultHeight: h === defaultWallHeight
		},
		...(w === 600 || w === 900) && h >= 500 ? [{
			id: `wall_hood_${w}_${h}`,
			label: `Hood Cabinet ${w}`,
			subtype: "Hood Cabinet",
			width: w,
			height: h,
			depth: 300,
			icon: "wall_hood",
			category: "wall",
			wallHeight: h,
			elevation: hang(h),
			isDefaultHeight: h === defaultWallHeight
		}] : []
	]));
	const tall = [
		...tallWidths.map((w) => ({
			id: `tall_pantry_${w}`,
			label: `Pantry ${w}`,
			subtype: "Pantry",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_pantry",
			category: "tall"
		})),
		...tallWidths.map((w) => ({
			id: `tall_glass_${w}`,
			label: `Glass ${w}`,
			subtype: "Glass Door",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "wall_glass",
			category: "tall"
		})),
		...tallWidths.map((w) => ({
			id: `tall_open_${w}`,
			label: `Open ${w}`,
			subtype: "Open Shelf",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "wall_open",
			category: "tall"
		})),
		...tallWidths.filter((w) => w >= 600).map((w) => ({
			id: `tall_oven_${w}`,
			label: `Oven Tower ${w}`,
			subtype: "Oven Tower",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_oven",
			category: "tall"
		})),
		...tallWidths.filter((w) => w >= 600).map((w) => ({
			id: `tall_doven_${w}`,
			label: `Dbl Oven ${w}`,
			subtype: "Double Oven",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_double_oven",
			category: "tall"
		})),
		...tallWidths.filter((w) => w >= 600).map((w) => ({
			id: `tall_ovenmicro_${w}`,
			label: `Oven + Micro ${w}`,
			subtype: "Oven + Microwave",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_oven_micro",
			category: "tall"
		})),
		...tallWidths.map((w) => ({
			id: `tall_niche_${w}`,
			label: `Appliance Niche ${w}`,
			subtype: "Appliance Niche",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_niche",
			category: "tall"
		})),
		...[
			600,
			700,
			800,
			900
		].map((w) => ({
			id: `tall_fridge_${w}`,
			label: `Fridge ${w}`,
			subtype: "Fridge",
			width: w,
			height: tallHeight,
			depth: 600,
			icon: "tall_fridge",
			category: "tall"
		})),
		...tallWidths.map((w) => ({
			id: `tall_broom_${w}`,
			label: `Broom ${w}`,
			subtype: "Broom/Linen",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "tall_broom",
			category: "tall"
		})),
		...[1100, 1200].map((w) => ({
			id: `tall_blind_${w}`,
			label: `Blind Tall ${w}`,
			subtype: "Blind",
			width: w,
			height: tallHeight,
			depth: 560,
			icon: "corner_blind",
			category: "tall"
		}))
	];
	const vanity = [
		...vanityWidths.map((w) => ({
			id: `van_sink_${w}`,
			label: `Vanity ${w}`,
			subtype: "Single Sink",
			width: w,
			height: baseHeight,
			depth: 550,
			icon: "vanity_sink",
			category: "vanity"
		})),
		...[750, 900].map((w) => ({
			id: `van_dsink_${w}`,
			label: `Double Sink ${w}`,
			subtype: "Double Sink",
			width: w,
			height: baseHeight,
			depth: 550,
			icon: "vanity_sink",
			category: "vanity"
		})),
		...vanityWidths.map((w) => ({
			id: `van_drw_${w}`,
			label: `Vanity Drw ${w}`,
			subtype: "Drawers",
			width: w,
			height: baseHeight,
			depth: 550,
			icon: "vanity_drawers",
			category: "vanity"
		}))
	];
	const diagonalHeight = topLine ? defaultWallHeight : wallHeights[1] ?? defaultWallHeight;
	return {
		base,
		wall,
		tall,
		vanity,
		corner: [
			{
				id: "corner_blind_1000",
				label: "Blind 1000",
				subtype: "Blind",
				width: 1e3,
				height: baseHeight,
				depth: 560,
				icon: "corner_blind",
				category: "corner"
			},
			{
				id: "corner_blind_1100",
				label: "Blind 1100",
				subtype: "Blind",
				width: 1100,
				height: baseHeight,
				depth: 560,
				icon: "corner_blind",
				category: "corner"
			},
			{
				id: "corner_blind_1200",
				label: "Blind 1200",
				subtype: "Blind",
				width: 1200,
				height: baseHeight,
				depth: 560,
				icon: "corner_blind",
				category: "corner"
			},
			{
				id: "corner_l_900",
				label: "L-Shape 900",
				subtype: "L-Shape",
				width: 900,
				height: baseHeight,
				depth: 900,
				icon: "corner_l",
				category: "corner"
			},
			{
				id: "corner_l_1000",
				label: "L-Shape 1000",
				subtype: "L-Shape",
				width: 1e3,
				height: baseHeight,
				depth: 1e3,
				icon: "corner_l",
				category: "corner"
			},
			{
				id: "corner_diag",
				label: "Diagonal Wall",
				subtype: "Diagonal",
				width: 900,
				height: diagonalHeight,
				depth: 300,
				icon: "corner_diagonal",
				category: "corner",
				elevation: hang(diagonalHeight)
			}
		],
		specialty: [
			{
				id: "spec_tv",
				label: "TV Unit",
				subtype: "Custom",
				width: 1800,
				height: 600,
				depth: 400,
				icon: "specialty_tv",
				category: "specialty",
				isCustom: true
			},
			{
				id: "spec_laundry",
				label: "Laundry",
				subtype: "Custom",
				width: 600,
				height: baseHeight,
				depth: 560,
				icon: "specialty_custom",
				category: "specialty",
				isCustom: true
			},
			{
				id: "spec_linen",
				label: "Linen Tower",
				subtype: "Custom",
				width: 450,
				height: tallHeight,
				depth: 400,
				icon: "tall_pantry",
				category: "specialty",
				isCustom: true
			},
			{
				id: "spec_bar",
				label: "Bar Unit",
				subtype: "Custom",
				width: 900,
				height: baseHeight,
				depth: 560,
				icon: "base_standard",
				category: "specialty",
				isCustom: true
			},
			{
				id: "spec_coffee",
				label: "Coffee Station",
				subtype: "Custom",
				width: 600,
				height: tallHeight,
				depth: 400,
				icon: "tall_oven",
				category: "specialty",
				isCustom: true
			}
		],
		accessories: [
			{
				id: "acc_sidepanel_base",
				label: "Side Panel Base",
				subtype: "Side Panel",
				width: 18,
				height: baseHeight,
				depth: 581,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_sidepanel_wall",
				label: "Side Panel Wall",
				subtype: "Side Panel",
				width: 18,
				height: wallHeights[0],
				depth: 321,
				icon: "accessory_filler",
				category: "accessories",
				wallHeight: wallHeights[0],
				elevation: hang(wallHeights[0])
			},
			{
				id: "acc_sidepanel_tall",
				label: "Side Panel Tall",
				subtype: "Side Panel",
				width: 18,
				height: tallHeight,
				depth: 581,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_toppanel_wall",
				label: "Top Panel Wall",
				subtype: "Top Panel",
				width: 600,
				height: 18,
				depth: 321,
				icon: "accessory_shelf",
				category: "accessories",
				elevation: hang(defaultWallHeight) + defaultWallHeight
			},
			{
				id: "acc_toppanel_hood",
				label: "Top Panel Hood",
				subtype: "Top Panel",
				width: 900,
				height: 18,
				depth: 320,
				icon: "accessory_shelf",
				category: "accessories",
				elevation: hang(850) + 850
			},
			{
				id: "acc_toppanel_tall",
				label: "Top Panel Tall",
				subtype: "Top Panel",
				width: 600,
				height: 18,
				depth: 581,
				icon: "accessory_shelf",
				category: "accessories",
				elevation: tallHeight + std.skirting_height_mm
			},
			{
				id: "acc_filler_50",
				label: "Filler 50mm",
				subtype: "Filler",
				width: 50,
				height: baseHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_filler_100",
				label: "Filler 100mm",
				subtype: "Filler",
				width: 100,
				height: baseHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_filler_150",
				label: "Filler 150mm",
				subtype: "Filler",
				width: 150,
				height: baseHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_filler_wall_50",
				label: "Filler Wall 50mm",
				subtype: "Filler",
				width: 50,
				height: wallHeights[0],
				depth: 300,
				icon: "accessory_filler",
				category: "accessories",
				wallHeight: wallHeights[0],
				elevation: hang(wallHeights[0])
			},
			{
				id: "acc_filler_wall_100",
				label: "Filler Wall 100mm",
				subtype: "Filler",
				width: 100,
				height: wallHeights[0],
				depth: 300,
				icon: "accessory_filler",
				category: "accessories",
				wallHeight: wallHeights[0],
				elevation: hang(wallHeights[0])
			},
			{
				id: "acc_filler_wall_150",
				label: "Filler Wall 150mm",
				subtype: "Filler",
				width: 150,
				height: wallHeights[0],
				depth: 300,
				icon: "accessory_filler",
				category: "accessories",
				wallHeight: wallHeights[0],
				elevation: hang(wallHeights[0])
			},
			{
				id: "acc_filler_tall_50",
				label: "Filler Tall 50mm",
				subtype: "Filler",
				width: 50,
				height: tallHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_filler_tall_100",
				label: "Filler Tall 100mm",
				subtype: "Filler",
				width: 100,
				height: tallHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_filler_tall_150",
				label: "Filler Tall 150mm",
				subtype: "Filler",
				width: 150,
				height: tallHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_sidepanel",
				label: "Side Panel",
				subtype: "Panel",
				width: 18,
				height: baseHeight,
				depth: 560,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_shelf_400",
				label: "Shelf 400",
				subtype: "Shelf",
				width: 400,
				height: 30,
				depth: 250,
				icon: "accessory_shelf",
				category: "accessories"
			},
			{
				id: "acc_shelf_600",
				label: "Shelf 600",
				subtype: "Shelf",
				width: 600,
				height: 30,
				depth: 250,
				icon: "accessory_shelf",
				category: "accessories"
			},
			{
				id: "acc_shelf_900",
				label: "Shelf 900",
				subtype: "Shelf",
				width: 900,
				height: 30,
				depth: 250,
				icon: "accessory_shelf",
				category: "accessories"
			},
			{
				id: "acc_shelf_1200",
				label: "Shelf 1200",
				subtype: "Shelf",
				width: 1200,
				height: 30,
				depth: 250,
				icon: "accessory_shelf",
				category: "accessories"
			},
			{
				id: "acc_toekick_600",
				label: "Toe Kick 600",
				subtype: "Toe Kick",
				width: 600,
				height: 100,
				depth: 60,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_toekick_900",
				label: "Toe Kick 900",
				subtype: "Toe Kick",
				width: 900,
				height: 100,
				depth: 60,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_toekick_1200",
				label: "Toe Kick 1200",
				subtype: "Toe Kick",
				width: 1200,
				height: 100,
				depth: 60,
				icon: "accessory_filler",
				category: "accessories"
			},
			{
				id: "acc_free_oven",
				label: "Freestanding Oven",
				subtype: "Freestanding Oven",
				width: 600,
				height: 850,
				depth: 600,
				icon: "accessory_gap_oven",
				category: "accessories"
			},
			{
				id: "acc_free_fridge_700",
				label: "Freestanding Fridge 700",
				subtype: "Freestanding Fridge",
				width: 700,
				height: 1800,
				depth: 700,
				icon: "accessory_gap_fridge",
				category: "accessories"
			},
			{
				id: "acc_free_fridge_900",
				label: "Freestanding Fridge 900",
				subtype: "Freestanding Fridge",
				width: 900,
				height: 1800,
				depth: 750,
				icon: "accessory_gap_fridge",
				category: "accessories"
			},
			{
				id: "acc_free_dish",
				label: "Freestanding Dishwasher",
				subtype: "Freestanding Dishwasher",
				width: 600,
				height: baseHeight,
				depth: 560,
				icon: "accessory_gap_dish",
				category: "accessories"
			},
			{
				id: "acc_free_hood",
				label: "Freestanding Hood",
				subtype: "Freestanding Hood",
				width: 900,
				height: 850,
				depth: 450,
				icon: "accessory_gap_hood",
				category: "accessories",
				elevation: hang(850)
			}
		],
		wallElevation,
		heights: {
			wall: wallHeights,
			defaultWall: defaultWallHeight
		}
	};
}
//#endregion
//#region src/features/kitchen_planner/newCabinet.js
function newPlannerCabinet(t, projectDefaults, baseHeight, place = {}) {
	const cab = {
		...t,
		id: place.id ?? Date.now(),
		x: place.x ?? 0,
		y: place.y ?? 0,
		material: "Particleboard",
		doorStyle: t.doorStyle || projectDefaults?.doorStyle || "Handle",
		carcassColor: t.carcassColor || projectDefaults?.carcassColor || "#F5F0E8",
		carcassMaterial: t.carcassMaterial || projectDefaults?.carcassMaterial || "matt",
		carcassMaterialCode: t.carcassMaterialCode || projectDefaults?.carcassMaterialCode || null,
		carcassMaterialName: t.carcassMaterialName || projectDefaults?.carcassMaterialName || null,
		carcassTextureUrl: t.carcassTextureUrl || projectDefaults?.carcassTextureUrl || null,
		frontColor: t.frontColor || projectDefaults?.frontColor || "#FFFFFF",
		frontMaterial: t.frontMaterial || projectDefaults?.frontFinish || "matt",
		frontMaterialCode: t.frontMaterialCode || projectDefaults?.frontMaterialCode || null,
		frontMaterialName: t.frontMaterialName || projectDefaults?.frontMaterialName || null,
		frontTextureUrl: t.frontTextureUrl || projectDefaults?.frontTextureUrl || null,
		frontMaterialThickness: t.frontMaterialThickness || projectDefaults?.frontMaterialThickness || 18,
		drawerSystem: t.drawerSystem || projectDefaults?.drawerSystem || "Local Bearing",
		drawerBoxConstruction: t.drawerBoxConstruction || projectDefaults?.drawerBoxConstruction || "wood_box",
		zonePreset: null,
		skirtingSides: ["front"],
		skirtingMaterial: projectDefaults?.skirtingMaterial || "match_countertop",
		...projectDefaults?.heightStandardId ? cabinetHeightStamp(roomHeightStandard(projectDefaults, baseHeight)) : {},
		baseHeight: baseHeight || 800
	};
	if (t.subtype === "Side Panel") {
		const th = cab.frontMaterialThickness || 18;
		cab.panelThickness = th;
		cab.width = th;
		cab.depth = (t.category === "wall" ? 300 : 560) + th + 3;
	}
	if (t.subtype === "Top Panel") {
		const th = cab.frontMaterialThickness || 18;
		cab.panelThickness = th;
		cab.height = th;
	}
	return cab;
}
//#endregion
//#region src/features/kitchen_planner/libraryMaterial.js
function libraryMaterial(t) {
	return {
		code: t.sku || `custom-${t.id}`,
		name: t.name,
		hex: t.fallback_hex || "#C8902A",
		finish: t.finish || "matt",
		category: t.material_type === "worktop" ? "worktop" : "solid",
		textureUrl: forceHttps(t.texture_image),
		supplierName: t.supplier_name || "",
		boardWidth: t.board_width || null,
		thickness: t.board_thickness || 18,
		coreMaterial: t.core_material || "particleboard"
	};
}
function frontThickness(mat) {
	return mat.thickness || (mat.finish === "wood" ? 22 : 18);
}
//#endregion
//#region src/features/quick_order/quickOrderAdapter.js
var OPENING_DOOR_STYLE = {
	gola: "Gola",
	handle: "Handle",
	push: "Push"
};
var CATALOG_GROUPS = [
	"base",
	"wall",
	"tall",
	"corner",
	"vanity",
	"accessories"
];
var PANEL_THICKNESS_SUBTYPES = {
	"Side Panel": "width",
	"Top Panel": "height"
};
var PASSTHROUGH_OPTIONS = [
	"doorCount",
	"zonePreset",
	"legDepth",
	"blindSide",
	"blindWidth",
	"hob",
	"shelves",
	"shelfMaterial",
	"shelfDouble",
	"openBoxMaterialSource",
	"nicheLowerDoorH",
	"nicheUpperDoorH",
	"hoodFrontH",
	"hoodShelfH",
	"floating"
];
function orderStandard(order, heightStandards) {
	const { standards = [], defaultId } = heightStandards || {};
	return standards.find((s) => s.id === order.height_standard_id) || standards.find((s) => s.id === defaultId) || standards[0];
}
function catalogTemplates(standard) {
	const lib = buildLibrary(standard);
	const out = {};
	CATALOG_GROUPS.forEach((g) => (lib[g] || []).forEach((t) => {
		out[t.id] = t;
	}));
	return out;
}
function carcassFields(mat) {
	if (!mat) return {};
	const m = libraryMaterial(mat);
	return {
		carcassColor: m.hex,
		carcassMaterial: m.finish,
		carcassMaterialCode: m.code,
		carcassMaterialName: m.name,
		carcassTextureUrl: m.textureUrl || null
	};
}
function frontFields(mat, finishKey) {
	if (!mat) return {};
	const m = libraryMaterial(mat);
	return {
		frontColor: m.hex,
		[finishKey]: m.finish,
		frontMaterialCode: m.code,
		frontMaterialName: m.name,
		frontTextureUrl: m.textureUrl || null,
		frontMaterialThickness: frontThickness(m)
	};
}
function drawerFields(system) {
	return system ? {
		drawerSystem: system.name,
		drawerBoxConstruction: system.box_construction || "wood_box"
	} : {};
}
function orderProjectDefaults(order, { materialsById = {}, drawerSystemsById = {}, standard }) {
	return {
		...projectHeightFields(standard),
		baseHeight: standard.base_height_mm,
		doorStyle: OPENING_DOOR_STYLE[order.opening_style] || "Handle",
		...carcassFields(materialsById[order.carcass_material]),
		...frontFields(materialsById[order.front_material], "frontFinish"),
		...drawerFields(drawerSystemsById[order.drawer_system]),
		skirtingMaterial: "match_countertop"
	};
}
function lineTemplate(line, templates) {
	const found = templates[line.options?.templateId];
	if (found) return found;
	return {
		category: line.category || "base",
		subtype: line.subtype || "Standard",
		width: line.width,
		height: line.height,
		depth: line.depth
	};
}
function lineToPlannerCabinet(line, ctx, copy = 0) {
	const { projectDefaults, templates, materialsById = {}, drawerSystemsById = {} } = ctx;
	const t = lineTemplate(line, templates);
	const overrides = {
		...carcassFields(materialsById[line.carcass_material]),
		...frontFields(materialsById[line.front_material], "frontMaterial"),
		...drawerFields(drawerSystemsById[line.drawer_system]),
		...line.opening_style ? { doorStyle: OPENING_DOOR_STYLE[line.opening_style] } : {}
	};
	const cab = Object.assign(newPlannerCabinet(t, projectDefaults, projectDefaults.baseHeight, { id: `qo-${line.id ?? line.uid}-${copy}` }), overrides);
	const fixed = PANEL_THICKNESS_SUBTYPES[cab.subtype];
	for (const dim of [
		"width",
		"height",
		"depth"
	]) {
		const v = Number(line[dim]);
		if (v > 0 && dim !== fixed) cab[dim] = v;
	}
	const options = line.options || {};
	PASSTHROUGH_OPTIONS.forEach((k) => {
		if (options[k] !== void 0 && options[k] !== null) cab[k] = options[k];
	});
	if (hasSingleDoorWidth(cab)) cab.hingeSide = line.hinge_side === "right" ? "right" : "left";
	else delete cab.hingeSide;
	if (line.lighting === "interior" || line.lighting === "both") cab.ledStripInterior = true;
	if (line.lighting === "under" || line.lighting === "both") cab.ledStripUnder = true;
	const accessories = (line.accessories || []).map((a, i) => ({
		uid: `qoa-${line.id ?? line.uid}-${i}`,
		accessoryId: a.accessory,
		qty: Math.max(1, Number(a.qty) || 1),
		options: a.options || {},
		spec: ctx.accessoriesById?.[a.accessory] ? accessorySpec(ctx.accessoriesById[a.accessory]) : a.spec || {}
	}));
	if (accessories.length) cab.accessories = accessories;
	return cab;
}
function fixedDimension(line) {
	return PANEL_THICKNESS_SUBTYPES[line?.subtype] || null;
}
function lineTakesHingeSide(line, ctx) {
	return hasSingleDoorWidth(lineToPlannerCabinet({
		...line,
		accessories: []
	}, ctx));
}
function orderCabinets(order, ctx) {
	return (order.lines || []).flatMap((line) => {
		const n = Math.max(1, Number(line.qty) || 1);
		return Array.from({ length: n }, (_, k) => ({
			...lineToPlannerCabinet(line, ctx, k),
			qoLine: line.id ?? line.uid
		}));
	});
}
function priceOrder(order, cabinets, { materialsById = {}, materialsMap = {}, drawerSystemsCatalog = [], production, standard, t }) {
	const countertop = materialsById[order.countertop_material];
	const skirtingM = Number(order.skirting_meters) || 0;
	const totals = withRoomBackPanel(null, () => computeProposalTotals({
		cabinets,
		prices: order.rates || {},
		margin: Number(order.margin_pct ?? 30),
		extras: (order.extras || []).map((e, i) => ({
			id: i + 1,
			label: e.label || "",
			qty: Number(e.qty) || 0,
			unitPrice: Number(e.unitPrice) || 0
		})),
		discount: order.discount && Object.keys(order.discount).length ? order.discount : null,
		materialsMap,
		drawerSystemsCatalog,
		countertopMat: countertop ? { code: countertop.sku } : null,
		countertopLm: Number(order.countertop_meters) || 0,
		skirting: skirtingM > 0 ? { quick_order: {
			meters: skirtingM,
			elbows: 0
		} } : {},
		skirtingHeight: standard?.skirting_height_mm || 0,
		production,
		t
	}));
	const cost = totals.costSubtotal + totals.overheadAmount;
	const lineCost = {};
	totals.pricedCabinets.forEach((c) => {
		lineCost[c.qoLine] = (lineCost[c.qoLine] || 0) + c.pricing.total;
	});
	const scale = totals.costSubtotal > 0 ? totals.grandTotal / totals.costSubtotal : 0;
	const lines = {};
	Object.entries(lineCost).forEach(([key, c]) => {
		lines[key] = {
			cost: round2(c * (1 + totals.overheadPct / 100)),
			price: round2(c * scale)
		};
	});
	return {
		totals,
		price: round2(totals.grandTotal),
		vat: round2(totals.vatAmount),
		cost: round2(cost),
		margin: round2(totals.afterDiscount - cost),
		marginPct: totals.afterDiscount > 0 ? round2((totals.afterDiscount - cost) / totals.afterDiscount * 100) : 0,
		lines,
		orderItemsPrice: round2((totals.costSubtotal - totals.cabinetsSubtotal) * scale)
	};
}
function round2(v) {
	return Math.round((Number(v) || 0) * 100) / 100;
}
//#endregion
//#region src/features/quick_order/quickOrderQuote.js
var byId = (rows) => Object.fromEntries((rows || []).map((r) => [r.id, r]));
var identity = (k) => k;
function engineContext(inputs = {}) {
	const flags = inputs.flags || {};
	applyEngineFlags(flags);
	setDrawerSystemCatalog(inputs.drawer_systems || []);
	return {
		flags,
		materials: inputs.materials || [],
		materialsById: byId(inputs.materials),
		materialsMap: textureMapFrom(inputs.materials),
		drawerSystems: inputs.drawer_systems || [],
		drawerSystemsById: byId(inputs.drawer_systems),
		accessories: inputs.accessories || [],
		accessoriesById: byId(inputs.accessories),
		heightStandards: {
			standards: flags.height_standards || [],
			defaultId: flags.default_height_standard
		},
		production: flags.production_pricing || {}
	};
}
function cabinetContext(order, ec) {
	const standard = orderStandard(order, ec.heightStandards);
	if (!standard) return null;
	return {
		standard,
		ctx: {
			projectDefaults: orderProjectDefaults(order, {
				materialsById: ec.materialsById,
				drawerSystemsById: ec.drawerSystemsById,
				standard
			}),
			templates: catalogTemplates(standard),
			materialsById: ec.materialsById,
			drawerSystemsById: ec.drawerSystemsById,
			accessoriesById: ec.accessoriesById
		}
	};
}
var positive = (v) => Number(v) > 0;
var lineKey = (line) => line.id ?? line.uid;
var isEmpty = (v) => v == null || String(v).trim() === "";
var DIMS = [
	"width",
	"height",
	"depth"
];
function lineFieldIssues(line) {
	const issues = [];
	const key = lineKey(line);
	const fixed = fixedDimension(line);
	for (const dim of DIMS) {
		if (dim === fixed) continue;
		const v = line[dim];
		if (isEmpty(v) || !positive(v)) {
			issues.push({
				code: "size_required",
				line: key,
				field: dim,
				params: { dim }
			});
			continue;
		}
		const range = sizeRange(line, dim);
		if (range && (Number(v) < range[0] || Number(v) > range[1])) issues.push({
			code: "size_range",
			line: key,
			field: dim,
			params: {
				dim,
				min: range[0],
				max: range[1]
			}
		});
	}
	const qty = Number(line.qty);
	if (isEmpty(line.qty) || !Number.isInteger(qty) || qty < QTY_LIMITS[0] || qty > QTY_LIMITS[1]) issues.push({
		code: "qty_range",
		line: key,
		field: "qty",
		params: {
			min: QTY_LIMITS[0],
			max: QTY_LIMITS[1]
		}
	});
	return issues;
}
function draftIssues(order) {
	const issues = [];
	if (!order.client) issues.push({
		code: "no_client",
		field: "client"
	});
	for (const line of order.lines || []) issues.push(...lineFieldIssues(line));
	return issues;
}
function validateOrder(order, ec) {
	const issues = draftIssues(order);
	if (!(order.lines || []).length) issues.push({
		code: "no_lines",
		field: "cabinet_search"
	});
	if (!order.carcass_material || !ec.materialsById[order.carcass_material]) issues.push({
		code: "no_carcass",
		field: "carcass_material"
	});
	if (!order.front_material || !ec.materialsById[order.front_material]) issues.push({
		code: "no_front",
		field: "front_material"
	});
	if (positive(order.countertop_meters) && !ec.materialsById[order.countertop_material]) issues.push({
		code: "no_countertop",
		field: "countertop_material"
	});
	const cc = cabinetContext(order, ec);
	if (!cc) return [...issues, {
		code: "no_height_standard",
		field: "height_standard"
	}];
	const badLines = new Set(issues.filter((i) => i.line != null).map((i) => i.line));
	for (const line of order.lines || []) {
		const key = lineKey(line);
		if (badLines.has(key)) continue;
		for (const ref of [
			"carcass_material",
			"front_material",
			"drawer_system"
		]) if (line[ref] && !(ref === "drawer_system" ? ec.drawerSystemsById : ec.materialsById)[line[ref]]) issues.push({
			code: "unknown_material",
			line: key,
			field: ref === "carcass_material" ? "carcass" : "front"
		});
		const [cab] = orderCabinets({
			...order,
			lines: [{
				...line,
				qty: 1
			}]
		}, cc.ctx);
		const codes = isCarcassCabinet(cab) ? [cab.carcassMaterialCode, cab.frontMaterialCode] : [cab.frontMaterialCode];
		const headerMissing = issues.some((i) => i.code === "no_carcass" || i.code === "no_front");
		if ((line.carcass_material || line.front_material || !headerMissing) && codes.some((code) => !code || !ec.materialsMap[code])) issues.push({
			code: "unresolved_material",
			line: key,
			field: line.front_material || !line.carcass_material ? "front" : "carcass"
		});
		if (lineTakesHingeSide(line, cc.ctx) && !["left", "right"].includes(line.hinge_side)) issues.push({
			code: "no_hinge",
			line: key,
			field: "hinge"
		});
		if (cab.subtype === "Blind") {
			if (!["left", "right"].includes(line.options?.blindSide)) issues.push({
				code: "no_blind_side",
				line: key,
				field: "blindSide"
			});
			const set = line.options?.blindWidth;
			const min = 200;
			const max = Math.max(min, Number(cab.width) - 103);
			const bw = blindPanelWidth(cab);
			if (!isEmpty(set) && !positive(set) || bw < min || bw > max) issues.push({
				code: "bad_blind_width",
				line: key,
				field: "blindWidth",
				params: {
					min,
					max
				}
			});
		}
	}
	return issues;
}
function orderPieces(cabinets, ec, woNumber) {
	const badges = cabinetBadges(cabinets);
	const kitchenCarcassSku = cabinets.find((c) => isCarcassCabinet(c) && c.carcassMaterialCode)?.carcassMaterialCode || null;
	return cabinets.flatMap((cab) => {
		const badge = badges.get(cab.id);
		return cabinetPieces(cab, badge, (code) => pieceId(woNumber || "WO", 0, badge, code), {
			kitchenCarcassSku,
			drawerSystems: ec.drawerSystems
		}).map((p) => ({
			...p,
			qoLine: cab.qoLine
		}));
	});
}
function unpricedMaterials(order, pieces, ec) {
	const bySku = Object.fromEntries(ec.materials.filter((m) => m.sku).map((m) => [m.sku, m]));
	const used = /* @__PURE__ */ new Map();
	for (const p of pieces) if (p.sku && bySku[p.sku]) used.set(p.sku, bySku[p.sku]);
	const top = ec.materialsById[order.countertop_material];
	if (top?.sku && Number(order.countertop_meters) > 0) used.set(top.sku, top);
	return [...used.values()].filter((m) => !hasCatalogPrice(m)).map((m) => ({
		id: m.id,
		sku: m.sku,
		name: m.name
	})).sort((a, b) => a.sku.localeCompare(b.sku));
}
function quoteOrder(order, inputs, { woNumber = null, t = identity } = {}) {
	const ec = engineContext(inputs);
	const issues = validateOrder(order, ec);
	const cc = cabinetContext(order, ec);
	if (!cc) return { issues };
	const cabinets = orderCabinets(order, cc.ctx);
	const { totals, ...summary } = priceOrder(order, cabinets, {
		materialsById: ec.materialsById,
		materialsMap: ec.materialsMap,
		drawerSystemsCatalog: ec.drawerSystems,
		production: ec.production,
		standard: cc.standard,
		t
	});
	const pieces = orderPieces(cabinets, ec, woNumber || "WO");
	return {
		issues,
		...summary,
		cabinetCount: cabinets.length,
		unpriced: unpricedMaterials(order, pieces, ec),
		...woNumber ? { pieces } : {},
		_totals: totals,
		_cabinets: cabinets
	};
}
function bomCost(pieces, inputs, rates) {
	const ec = engineContext(inputs);
	const boards = pieceMaterialCost(pieces, {
		materialsMap: ec.materialsMap,
		prices: rates,
		production: ec.production
	});
	return Math.round(boards * (1 + normalizeProductionPricing(ec.production).overhead_pct / 100) * 100) / 100;
}
//#endregion
//#region src/features/quick_order/server/engineCli.js
var ENGINE_VERSION = "9171d1228e00";
function run(req) {
	if (req.op === "quote") {
		const { _totals, _cabinets, ...out } = quoteOrder(req.order, req.inputs, { woNumber: req.wo_number || null });
		return out;
	}
	if (req.op === "bom_cost") return { costs: (req.sets || []).map((pieces) => bomCost(pieces, req.inputs, req.rates)) };
	throw new Error(`unknown op ${req.op}`);
}
var raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	raw += chunk;
});
process.stdin.on("end", () => {
	try {
		process.stdout.write(JSON.stringify({
			...run(JSON.parse(raw)),
			engine_version: ENGINE_VERSION
		}));
	} catch (e) {
		process.stdout.write(JSON.stringify({ error: String(e?.stack || e) }));
		process.exitCode = 1;
	}
});
//#endregion
export {};
