import { geographicEntitlements, geographicRuleAllowed } from './supporter-geo.js';
import { enrichCustomGroup } from './supporter-custom.js';
import { billingReady } from './supporter-billing.js';
import { planFeatures, hasFeature, imageTier } from '../site/supporter/plan-features.js';
import { IMAGE_RULE_TYPES, isImageRuleType, isImageRuleV2Type, deliveredImageType, imageRulesEnabled, imageRulesV2Enabled, thunderRadarEnabled, extraImageTypesEnabled, imageRuleSnapshotFields } from './supporter-image-rules.js';
import { developerSubscriptionSummary, isSupporterDeveloper, supporterDeveloperIds } from './supporter-developer.js';
export const ACTIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid', 'paused']);
const ALLOWED_RULE_TYPES = new Set(['earthquake', 'eew', 'tsunami', 'weather', 'rain-radar', ...IMAGE_RULE_TYPES]);
const REGION_IDS = new Set(['all','hokkaido','tohoku','kanto-koshin','hokuriku','tokai','kinki','chugoku','shikoku','kyushu-north','kyushu-south-amami','okinawa']);
const DETAIL_IDS = Object.freeze({
    earthquake:new Set(['all','intensity-flash','hypocenter','hypocenter-intensity','long-period','distant-earthquake','hypocenter-update']),
    eew:new Set(['all','forecast','warning']),
    tsunami:new Set(['all','warning-advisory-forecast','tide-arrival','offshore-observation','observation']),
    weather:new Set(['all','heavy-rain-level','landslide-level','storm-surge-level','storm-blizzard-warning','wave-warning','heavy-snow-warning','other-advisory','tornado','record-short-rain','designated-river','heatstroke','early-weather','general-weather','typhoon','weather-disaster','linear-rainband','significant-snow','weather-commentary','tide-commentary']),
    'rain-radar':new Set(['all']),
});
const WEATHER_ALERT_DETAILS = new Set(['heavy-rain-level','landslide-level','storm-surge-level']);
const WEATHER_WARNING_DETAILS = new Set(['storm-blizzard-warning','wave-warning','heavy-snow-warning','other-advisory']);
const MAX_RULE_COMBINATIONS = 60;
const SNAPSHOT_TTL_SECONDS = 30 * 60 * 60;
const MAX_RULES = 10_000;
const MAX_RESPONSE_BYTES = 128 * 1024;

// テスト公開中（SUPPORTER_PREVIEW_OPEN=true かつ一般公開前）は、許可リスト（SUPPORTER_TEST_USER_IDS）の
// 利用者と、テスト公開を始めた時刻（SUPPORTER_PREVIEW_OPENED_AT）より前に登録済みのアカウントだけを
// 配信対象にする。テスト公開後に外部の人が登録・テスト決済をしても本番の配信には使わない。
// 開始時刻が未設定・不正なら、許可リストの利用者だけにする（安全側）。
function snapshotUserAllowed(env, row) {
    if (isSupporterDeveloper(env, row?.discord_user_id)) return true;
    const flag = name => String(env[name] ?? '').trim().toLowerCase() === 'true';
    if (flag('SUPPORTER_PUBLIC_ENABLED') || !flag('SUPPORTER_PREVIEW_OPEN')) return true;
    const allowed = new Set(String(env.SUPPORTER_TEST_USER_IDS ?? '').split(',').map(value => value.trim()).filter(value => /^\d{17,20}$/.test(value)));
    if (allowed.has(String(row?.discord_user_id || ''))) return true;
    const openedAt = Date.parse(String(env.SUPPORTER_PREVIEW_OPENED_AT ?? ''));
    const registeredAt = Date.parse(String(row?.registered_at ?? ''));
    return Number.isFinite(openedAt) && Number.isFinite(registeredAt) && registeredAt < openedAt;
}

function clean(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function rulesFromSettings(settingsJson) {
    try {
        const value = JSON.parse(settingsJson || '{}');
        return Array.isArray(value?.rules) ? value.rules.filter(rule => clean(rule?.detail) !== 'flood-level').map(rule => ({
            ...rule,
            details: (Array.isArray(rule?.details) && rule.details.length ? rule.details : [rule?.detail || 'all']).map(clean).filter(detail=>detail&&detail!=='flood-level'),
            regions: isImageRuleType(rule?.type) ? rule?.regions : (Array.isArray(rule?.regions) && rule.regions.length ? rule.regions : [rule?.region || 'all']).map(clean).filter(Boolean),
            conditions: Array.isArray(rule?.conditions) ? rule.conditions.filter(condition => !(clean(condition?.kind) === 'detail' && clean(condition?.value) === 'flood-level')) : rule?.conditions,
        })) : [];
    } catch {
        return [];
    }
}

export function expandSupporterRule(rule) {
    if (!rule || isImageRuleType(rule.type) || !DETAIL_IDS[rule.type]) return [rule];
    const details=[...new Set((Array.isArray(rule.details)&&rule.details.length?rule.details:[rule.detail||'all']).map(clean).map(value=>rule.type==='eew'&&value==='intensity-change'?'forecast':value).filter(Boolean))];
    const regions=[...new Set((Array.isArray(rule.regions)&&rule.regions.length?rule.regions:[rule.region||'all']).map(clean).filter(Boolean))];
    if(!details.length||!regions.length||details.length*regions.length>MAX_RULE_COMBINATIONS)return [];
    if(details.includes('all')&&details.length>1||regions.includes('all')&&regions.length>1)return [];
    if(details.some(value=>!DETAIL_IDS[rule.type].has(value))||regions.some(value=>!REGION_IDS.has(value)))return [];
    if(regions.length>1&&['prefecture','district','municipality'].some(key=>rule[key]&&rule[key]!=='all'))return [];
    return details.flatMap(detail=>regions.map(region=>{
        const expanded={...rule,detail,region};
        if(rule.templates?.[detail])expanded.template=rule.templates[detail];else delete expanded.template;
        delete expanded.details;delete expanded.regions;delete expanded.templates;
        if(rule.type==='weather'){
            if(!WEATHER_ALERT_DETAILS.has(detail))expanded.weatherLevel='';
            if(!WEATHER_WARNING_DETAILS.has(detail))expanded.warningLevel='';
        }
        if(rule.type==='eew'&&detail!=='warning')expanded.eewWarningAreaMode='';
        if(rule.type==='eew'&&detail==='warning'){expanded.intensityMode='';expanded.intensity='';expanded.magnitudeMode='';expanded.magnitudeMin=null;if(Array.isArray(rule.conditions))expanded.conditions=rule.conditions.filter(item=>!['intensity','magnitude'].includes(item?.kind));}
        return expanded;
    }));
}

function normalizedRule(rule, id) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || !ALLOWED_RULE_TYPES.has(clean(rule.type))) return null;
    const guildId = clean(rule.guildId);
    const channelIds = [...new Set((Array.isArray(rule.channelIds) && rule.channelIds.length
        ? rule.channelIds
        : [rule.channelId]).map(clean).filter(value => /^\d{17,20}$/.test(value)))];
    if (!/^\d{17,20}$/.test(guildId) || !channelIds.length) return null;
    // 保存済みの古いデータに21件以上あっても、スナップショット全体（全利用者分）が拒否されないよう20件で切る。
    const limitedChannelIds = channelIds.slice(0, 20);
    return {
        ...rule,
        id,
        guildId,
        channelId: limitedChannelIds[0],
        channelIds: limitedChannelIds,
    };
}

async function digestPrefix(value) {
    const bytes = new TextEncoder().encode(value);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...digest.slice(0, 8)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function buildSupporterSnapshot(db, env, loadSubscriptions, nowMs = Date.now()) {
    // 停止時刻（翌月1日0時）を過ぎた未払いは、停止の定期処理が遅れても含めない。整数だけを埋め込む。
    const rows = await supporterEntitlementRows(db, env, nowMs);
    const accounts = (rows || []).filter(row => snapshotUserAllowed(env, row));
    const customerIds = [...new Set(accounts.map(row => clean(row.customer_id)).filter(Boolean))];
    const grouped = await enrichCustomGroup(db,accounts,await loadSubscriptions(env, customerIds));
    const rules = [];
    const imagesEnabled = imageRulesEnabled(env);
    // eew-map / warning-table: only once every home server and the AWS Lambda know them.
    const imagesV2Enabled = imagesEnabled && imageRulesV2Enabled(env);
    const imageAvailability = {thunderRadar: imagesEnabled && thunderRadarEnabled(env), extraImages: imagesEnabled && extraImageTypesEnabled(env)};
    for (const row of accounts) {
        const developer = isSupporterDeveloper(env, row.discord_user_id);
        const subscriptions = developer ? [developerSubscriptionSummary()] : (grouped.get(row.customer_id) || []);
        const entitled = subscriptions.some(isActiveSupporterSubscription);
        if (!entitled) continue;
        const geographicAccess = geographicEntitlements(subscriptions);
        const features = planFeatures(subscriptions);
        const rainfallThresholdAllowed = hasFeature(features, 'rainfallThreshold');
        const tier = imageTier(subscriptions);
        const custom=subscriptions.find(item=>item?.managedCustom===true&&ACTIVE_SUBSCRIPTION_STATUSES.has(item.status));
        const allRules=rulesFromSettings(row.settings_json);
        // Fail closed on unapproved custom-plan combinations, without deleting settings.
        if(custom&&allRules.length>custom.rules)continue;
        const guilds=new Set(),channels=new Set();
        for(const rule of allRules){
          const destinations=Array.isArray(rule.channelIds)&&rule.channelIds.length?rule.channelIds:[rule.channelId];
          guilds.add(String(rule.guildId||''));
          for(const channel of destinations)channels.add(String(rule.guildId||'')+':'+String(channel||''));
          if(custom&&((!custom.complexConditions&&(rule.conditionLogic==='or'||rule.conditions?.length))||
            (!custom.multiDestination&&destinations.length>1)))break;
        }
        if(custom&&(guilds.size>custom.servers||channels.size>custom.channels||allRules.some(rule=>(!custom.complexConditions&&(rule.conditionLogic==='or'||rule.conditions?.length))||(!custom.multiDestination&&Array.isArray(rule.channelIds)&&rule.channelIds.length>1))))continue;
        const firstRuleIndex = rules.length;
        for (const [index, rule] of allRules.entries()) {
            if (isImageRuleType(rule?.type)) {
                // Image rules ship only while the rollout flag is on (kill switch) and only when
                // the owner's features allow the type; paid filters are never widened on downgrade.
                if (!imagesEnabled || (isImageRuleV2Type(rule.type) && !imagesV2Enabled)) continue;
                const fields = imageRuleSnapshotFields(rule, features, tier, imageAvailability);
                if (!fields) continue;
                const id = `rule-${await digestPrefix(`${row.discord_user_id}:${Number(row.revision) || 0}:${index + 1}`)}`;
                const base = normalizedRule(rule, id);
                if (base) {
                    // 気象防災速報の「記録的短時間大雨情報」は、配信側の既存の描画（record-heavy-rain）へ内部ルールとして渡す
                    const withRecord = rule.type === 'weather-bulletin' && Array.isArray(fields.products) && fields.products.includes('VPOA50');
                    const products = withRecord ? fields.products.filter(item => item !== 'VPOA50') : fields.products;
                    if (!withRecord || products.length) rules.push({id, name: clean(rule.name).slice(0, 80), type: deliveredImageType(base.type), guildId: base.guildId, channelId: base.channelId, channelIds: base.channelIds, ...fields, ...(withRecord ? {products} : {})});
                    if (withRecord) {
                        const recordId = `rule-${await digestPrefix(`${row.discord_user_id}:${Number(row.revision) || 0}:${index + 1}:record`)}`;
                        rules.push({id: recordId, name: clean(rule.name).slice(0, 80), type: 'record-heavy-rain', guildId: base.guildId, channelId: base.channelId, channelIds: base.channelIds, region: fields.region, tier: fields.tier, features: [...new Set([...(fields.features || []), 'recordHeavyRain'])].sort()});
                    }
                }
                continue;
            }
            // Never broaden a previously paid geographic filter on downgrade.
            // Suspend incompatible rules until the customer chooses a new scope.
            if (!geographicRuleAllowed(rule, geographicAccess)) continue;
            // Do not broaden a Basic contract's previously saved Plus-only threshold.
            if (rule.type==='rain-radar' && rule.radarCondition==='rainfall-threshold' && !rainfallThresholdAllowed) continue;
            const expandedRules=expandSupporterRule(rule);
            for(const [combinationIndex,expanded] of expandedRules.entries()){
                const id = `rule-${await digestPrefix(`${row.discord_user_id}:${Number(row.revision) || 0}:${index + 1}:${combinationIndex + 1}`)}`;
                const value = normalizedRule(expanded, id);
                if (value) rules.push(value);
            }
        }
        if (developer && rules.length > firstRuleIndex) await recordDeveloperSnapshotAudit(db,row.discord_user_id,Number(row.revision)||0,rules.length-firstRuleIndex);
    }
    if (rules.length > MAX_RULES) throw new Error('Supporter snapshot rule limit exceeded');
    const generatedAtMs = Math.max(1_000, Math.floor(Number(nowMs)));
    const generatedAt = Math.floor(generatedAtMs / 1000);
    const canonicalRules = JSON.stringify(rules);
    return {
        // V2 explicitly prevents old delivery workers from interpreting new
        // municipality filters as broad region-only routes during rollout.
        // V4 carries existing paid image rules. V5 adds weather-bulletin / river-flood; old home servers
        // reject unknown rule types, so snapshots without it stay on their previous version.
        schemaVersion: rules.some(rule => ['weather-bulletin','river-flood'].includes(rule.type)) ? 5 : rules.some(rule => isImageRuleType(rule.type)) ? 4 : rules.some(rule => rule.type === 'eew' && rule.sendFinalReport === false) ? 3 : rules.some(rule => ['prefecture','district','municipality'].some(key => rule[key] && rule[key] !== 'all') || rule.strictMunicipality === true) ? 2 : 1,
        version: `supporter-${generatedAtMs}-${await digestPrefix(canonicalRules)}`,
        generatedAt,
        expiresAt: generatedAt + SNAPSHOT_TTL_SECONDS,
        routing: {
            dedicatedMinDestinations: 100,
            urlsPerWorker: 25,
            maxDedicatedWorkers: 10,
        },
        rules,
    };
}

export const isActiveSupporterSubscription = item => item?.recognizedPlan !== false && ACTIVE_SUBSCRIPTION_STATUSES.has(item?.status);

export async function supporterEntitlementRows(db, env = {}, nowMs = Date.now()) {
    const nowSeconds = Math.max(0, Math.floor(Number(nowMs) / 1000)) || 0;
    const developerIds = supporterDeveloperIds(env);
    const developerClause = developerIds.length ? ` OR a.discord_user_id IN (${developerIds.map(()=>'?').join(',')})` : '';
    const statement = db.prepare(`SELECT a.discord_user_id,a.settings_json,a.revision,a.registered_at,b.customer_id
        FROM supporter_accounts a
        LEFT JOIN supporter_billing b ON b.discord_user_id=a.discord_user_id
        WHERE ((a.account_status='active' AND b.customer_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM supporter_dunning d
            WHERE d.customer_id=b.customer_id AND (d.status='suspended'
              OR (d.status IN ('suspend_scheduled','retry_scheduled') AND d.suspend_at<=${nowSeconds}))
          ))${developerClause})
        ORDER BY a.discord_user_id`);
    const rows = developerIds.length ? await statement.bind(...developerIds).all() : await statement.all();
    return rows.results || [];
}

async function recordDeveloperSnapshotAudit(db,discordUserId,revision,ruleCount){
 try{
  await db.prepare(`INSERT INTO admin_audit_events
   (id,actor,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)`)
   .bind(crypto.randomUUID(),'system','supporter.developer_snapshot_included','supporter_account',discordUserId,JSON.stringify({revision,ruleCount}),new Date().toISOString()).run();
 }catch(error){console.error('Developer snapshot audit write failed',{errorName:error?.name||'Error'});}
}

async function readBoundedJson(response) {
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_RESPONSE_BYTES) throw new Error('Supporter snapshot publisher response is too large');
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) throw new Error('Supporter snapshot publisher response is too large');
    try {
        return JSON.parse(text);
    } catch {
        throw new Error('Supporter snapshot publisher returned invalid JSON');
    }
}

export async function publishSupporterSnapshot(env, snapshot) {
    const endpoint = clean(env.AWS_CHANNEL_DIRECTORY_URL);
    const token = clean(env.AWS_CHANNEL_DIRECTORY_TOKEN);
    if (!endpoint || !token) return {published: false, reason: 'not_configured'};
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new Error('Supporter snapshot publisher must use HTTPS');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                action: 'supporter-snapshot',
                actor: 'system@dpi-bot.com',
                requestId: crypto.randomUUID(),
                snapshot,
            }),
            signal: controller.signal,
        });
    } finally {
        clearTimeout(timeout);
    }
    const result = await readBoundedJson(response);
    if (!response.ok || result?.success !== true) {
        // 拒否理由を残す（30時間で期限切れになり全員の配信が止まるため、原因を追えるように）。
        console.error('Supporter snapshot rejected', {status: response.status, message: String(result?.message || result?.error || '').slice(0, 200)});
        throw new Error('Supporter snapshot publisher rejected the update');
    }
    return {published: result.published === true, version: clean(result.version) || snapshot.version};
}

export async function refreshSupporterSnapshot(env, db, loadSubscriptions, nowMs = Date.now()) {
    if (!clean(env.AWS_CHANNEL_DIRECTORY_URL) || !clean(env.AWS_CHANNEL_DIRECTORY_TOKEN)) {
        return {published: false, reason: 'not_configured'};
    }
    // 決済設定が無い状態では契約一覧が空になり、「ルール0件」の正しいスナップショットとして全員の配信を止めてしまう。
    if (!billingReady(env)) return {published: false, reason: 'billing_not_ready'};
    const snapshot = await buildSupporterSnapshot(db, env, loadSubscriptions, nowMs);
    return {...await publishSupporterSnapshot(env, snapshot), snapshot};
}

export async function refreshSupporterSnapshotSafely(env, db, loadSubscriptions, reason = 'unknown') {
    try {
        return await refreshSupporterSnapshot(env, db, loadSubscriptions);
    } catch (error) {
        console.error('Supporter snapshot refresh failed', {reason, errorName: error?.name || 'Error'});
        return {published: false, reason: 'failed'};
    }
}
