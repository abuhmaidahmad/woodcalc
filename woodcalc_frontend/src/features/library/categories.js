export const CATEGORY_KINDS = {
  appliance: ['fridge', 'oven', 'hob', 'hood', 'dishwasher', 'microwave'],
  sink_tap: ['sink', 'tap'],
  chair: ['chair', 'stool'],
  table: ['table', 'bar_table'],
  decor: ['vase', 'flowers', 'bowl', 'books'],
  plant: ['plant'],
  tableware: ['fruit_bowl', 'cutting_board', 'dish_rack', 'plates'],
  small_appliance: ['toaster', 'kettle', 'coffee_machine'],
  light_pendant: ['pendant'],
  handle: ['pull', 'knob'],
}

export const CATEGORIES = Object.keys(CATEGORY_KINDS)
export const MOUNT_TYPES = ['floor', 'wall', 'surface', 'ceiling']
export const DEFAULT_MOUNT = {
  appliance: 'floor', sink_tap: 'surface', chair: 'floor', table: 'floor', decor: 'surface', plant: 'floor',
  tableware: 'surface', small_appliance: 'surface', light_pendant: 'ceiling', handle: 'surface',
}
export const DEFAULT_WALL_HEIGHT_MM = 1500
export const DEFAULT_DROP_MM = 700
export const DECOR_CATEGORIES = ['decor', 'plant', 'tableware']
export const MATERIAL_PRESETS = ['steel', 'chrome', 'glass', 'gloss', 'fabric', 'leather', 'wood', 'matte']

export const isDecor = (item) => DECOR_CATEGORIES.includes(item?.category)
export const defaultInProposal = (category) => !DECOR_CATEGORIES.includes(category)
