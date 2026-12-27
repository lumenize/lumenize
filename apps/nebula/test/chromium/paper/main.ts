/**
 * The page the browser commands of `open-paper.ts` open: `Paper.vue` under an app's stylesheet. Its
 * store is the real factory's, and only the bytes are stood in for: picture 7 is a PNG 107 pixels
 * wide, so a test finds each picture in the PDF by its width. Each comes after a wait, as a download does.
 */
import { createVaporApp } from 'vue';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { createLumenizeUi } from '@lumenize/ui';
import Paper from './Paper.vue';
import './style.css';

const asked = new URLSearchParams(location.search);
const { client, store } = createNebulaClient({
  baseUrl: asked.get('baseUrl')!, platformOrigin: asked.get('platformOrigin')!, ontologyVersion: 'v1', onShouldRefreshUI: () => {},
});

client.resources.files.url = async (_version, file) => {
  if (file.name === asked.get('gone')) throw new Error('refused');
  await new Promise((wait) => setTimeout(wait, 50));
  const number = Number.parseInt(file.name);
  const canvas = new OffscreenCanvas(100 + number, 60);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.fillStyle = `hsl(${number * 9} 70% 50%)`;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }));
};

store.lmz.toasts.push({ message: 'A toast over the page.', color: 'info' });
createVaporApp(Paper, { where: asked.get('where') }).use(createLumenizeUi({ store })).mount('#app');
