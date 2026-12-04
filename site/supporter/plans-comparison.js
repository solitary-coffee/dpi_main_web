import {IMAGE_OPTIONS, optionNeeded} from './image-options.js';
import {PLAN_FEATURES} from './plan-features.js';

export function imageOptionRows() {
 return IMAGE_OPTIONS.filter(option => optionNeeded(PLAN_FEATURES.supporter, option)).map(option => ({
  id: option.id,
  label: option.label,
  yen: option.yen,
 }));
}

function showImageOptions() {
 const tbody = document.querySelector('#image-options-body');
 if (!tbody) return;
 for (const option of imageOptionRows()) {
  const row = document.createElement('tr');
  row.dataset.imageOption = option.id;
  const name = document.createElement('th');
  name.scope = 'row';
  name.textContent = option.label;
  const price = document.createElement('td');
  price.textContent = `${option.yen.toLocaleString('ja-JP')}円`;
  row.append(name, price);
  tbody.append(row);
 }
}

if (typeof document !== 'undefined') {
 showImageOptions();
}
