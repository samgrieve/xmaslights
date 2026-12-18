import { api } from './api.js';
import { store } from './store.js';

export async function refreshBoot() {
  const data = await api.get('/bootstrap');
  store.set({ boot: data, user: data.user });
  document.title = data.appName;
  return data;
}
