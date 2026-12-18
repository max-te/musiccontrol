import { mount } from 'svelte';
import App from './App.svelte';
import { getLocale, localizeDocument } from './lib/i18n';

localizeDocument(document, getLocale());

const target = document.getElementById('app');
if (!target) throw new Error('#app element missing');

export default mount(App, { target });
