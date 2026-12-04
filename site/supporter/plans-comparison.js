import {IMAGE_OPTIONS, optionNeeded} from './image-options.js';
import {PLAN_FEATURES} from './plan-features.js';

const STANDARD_PLANS = Object.freeze([
 ['Basic', PLAN_FEATURES.supporter],
 ['Plus', PLAN_FEATURES.plus],
 ['Pro', PLAN_FEATURES.pro],
]);

export function imageOptionPlanLabel(option) {
 const plans = STANDARD_PLANS.filter(([, features]) => optionNeeded(features, option)).map(([label]) => label);
 if (plans.length === 0) return '追加不要';
 if (plans.length === STANDARD_PLANS.length) return 'Basic〜Pro';
 return plans.join('・');
}

export function imageOptionRows() {
 return IMAGE_OPTIONS.map(option => ({
  id: option.id,
  label: option.label,
  yen: option.yen,
  plans: imageOptionPlanLabel(option),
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
  const plans = document.createElement('td');
  plans.textContent = option.plans;
  row.append(name, price, plans);
  tbody.append(row);
 }
}

if (typeof document !== 'undefined') {
 showImageOptions();
}
