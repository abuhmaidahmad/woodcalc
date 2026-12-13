export const CATEGORY_KINDS = {
  appliance: ['fridge', 'oven', 'hob', 'hood', 'dishwasher'],
  sink_tap: ['sink', 'tap'],
  chair: ['chair', 'stool'],
  decor: ['vase', 'flowers', 'bowl', 'books'],
}

export const CATEGORIES = Object.keys(CATEGORY_KINDS)
export const MOUNT_TYPES = ['floor', 'wall', 'surface']
export const DEFAULT_MOUNT = { appliance: 'floor', sink_tap: 'surface', chair: 'floor', decor: 'surface' }
export const DEFAULT_WALL_HEIGHT_MM = 1500

export const isDecor = (item) => item?.category === 'decor'
export const defaultInProposal = (category) => category !== 'decor'
