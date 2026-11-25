export * from './domain/snapshot';

export const ITEM_TAGS = ['signature', 'new', 'bestseller', 'chef_pick'] as const;
export type ItemTag = (typeof ITEM_TAGS)[number];
