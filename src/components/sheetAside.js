// The right-hand column of a wide sheet on a laptop. A map inside the sheet renders there instead of
// in the scrolling column: { wide, node } (node is null until the column is on screen).
import { createContext, useContext } from 'react';

export const SheetAside = createContext({ wide: false, node: null });
export const useSheetAside = () => useContext(SheetAside);
