import { ORDER_NO_PATTERN } from './contract';

const SPLIT = new RegExp(`(${ORDER_NO_PATTERN.source})`, 'g');
export const IS_ORDER_NO = new RegExp(`^${ORDER_NO_PATTERN.source}$`);

/** Split text into plain strings and order numbers. */
export const splitOrderNumbers = (text: string): string[] => text.split(SPLIT).filter((s) => s !== '');
