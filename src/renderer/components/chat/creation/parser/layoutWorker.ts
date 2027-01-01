import { parseLayout } from '../../../../../shared/creation/markup';

self.onmessage = ({data}: MessageEvent<string>) => self.postMessage(parseLayout(data));
