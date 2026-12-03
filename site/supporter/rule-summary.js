function selectedLabels(values, choices) {
 const selected = new Set(Array.isArray(values) ? values : []);
 return (choices || []).filter(([id]) => id !== 'all' && selected.has(id)).map(([, label]) => label);
}

function joinJapanese(values) {
 if (values.length < 2) return values[0] || '';
 return `${values.slice(0, -1).join('、')}と${values.at(-1)}`;
}

function optionLabel(choices, value) {
 return (choices || []).find(([id]) => id === value)?.[1] || '';
}

export function buildRuleSummary(rule, choices = {}) {
 const regions = selectedLabels(rule?.regions, choices.regions);
 const details = selectedLabels(rule?.details, choices.details);
 const place = regions.length ? `${joinJapanese(regions)}で、` : '';
 const detail = details.length ? `${joinJapanese(details)}を、` : '';
 const logic = rule?.conditionLogic === 'or' ? ' または ' : ' かつ ';

 if (rule?.type === 'earthquake' || rule?.type === 'eew') {
  const conditions = [];
  if (rule.intensityMode === 'threshold') {
   const label = optionLabel(choices.intensities, rule.intensity);
   if (label) conditions.push(`震度${label}以上`);
  } else if (rule.intensityMode === 'increase') conditions.push('震度が上昇');
  if (rule.magnitudeMode === 'threshold' && Number.isFinite(Number(rule.magnitudeMin))) conditions.push(`M${Number(rule.magnitudeMin).toFixed(1)}以上`);
  else if (rule.magnitudeMode === 'increase') conditions.push('マグニチュードが上昇');
  const when = conditions.length ? `${conditions.join(logic)} のとき` : '';
  return `${place}${detail}${when || '条件に一致したとき'}配信します。`;
 }

 if (rule?.type === 'rain-radar') {
  const condition = optionLabel(choices.radarConditions, rule.radarCondition);
  const when=condition&&rule.radarCondition!=='all'?(condition.endsWith('検出')?`${condition}したとき`:`${condition}のとき`):'雨雲レーダーを';
  return `${place}${when}配信します。`;
 }

 if (rule?.type === 'weather') {
  const conditions = [];
  if (rule.weatherLevel && rule.weatherLevel !== 'all') conditions.push(optionLabel(choices.weatherLevels, rule.weatherLevel));
  if (rule.warningLevel && rule.warningLevel !== 'all') conditions.push(optionLabel(choices.warningLevels, rule.warningLevel));
  const suffix = conditions.filter(Boolean).length ? `${conditions.filter(Boolean).join(logic)}の条件で` : '';
  return `${place}${detail || '気象情報を、'}${suffix ? `${suffix}配信` : '発表時に配信'}します。`;
 }

 if (rule?.type === 'tsunami') return `${place}${detail || '津波情報を、'}発表時に配信します。`;
 return `${place}${detail || '選択した情報を、'}条件に一致したとき配信します。`;
}
