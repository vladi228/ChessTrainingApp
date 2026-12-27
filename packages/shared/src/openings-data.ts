// Loaded separately from the rest of @chess/shared (import '@chess/shared/openings-data'),
// so the web app can fetch it only when needed.
import type { OpeningData } from './openings';
import raw from './openings-data.json';

const data = raw as unknown as OpeningData;
export default data;
