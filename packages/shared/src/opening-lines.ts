// Every named opening line (UCI moves), for the opening trainer. Loaded separately from the rest
// of @chess/shared (import '@chess/shared/opening-lines'), so the web app fetches it only when needed.
import raw from './opening-lines.json';
import type { OpeningLinesData } from './training';

const data = raw as unknown as OpeningLinesData;
export default data;
