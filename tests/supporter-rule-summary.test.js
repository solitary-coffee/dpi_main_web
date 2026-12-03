import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRuleSummary} from '../site/supporter/rule-summary.js';

const choices={
 regions:[['all','全国'],['hokkaido','北海道地方'],['tohoku','東北地方']],
 details:[['all','すべて'],['warning','緊急地震速報（警報）']],
 intensities:[['5-','5弱']],
 radarConditions:[['all','定時更新'],['rain-detected','対象地方で降雨を検出']],
 weatherLevels:[['all','すべて'],['4','警戒レベル4以上']],
 warningLevels:[['all','注意報以上'],['warning','警報以上']],
};

test('地震条件のAND・ORと複数地方を日本語で要約する',()=>{
 const base={type:'earthquake',regions:['hokkaido','tohoku'],details:['all'],intensityMode:'threshold',intensity:'5-',magnitudeMode:'threshold',magnitudeMin:'5'};
 assert.equal(buildRuleSummary({...base,conditionLogic:'and'},choices),'北海道地方と東北地方で、震度5弱以上 かつ M5.0以上 のとき配信します。');
 assert.equal(buildRuleSummary({...base,conditionLogic:'or'},choices),'北海道地方と東北地方で、震度5弱以上 または M5.0以上 のとき配信します。');
});

test('空または全対象の選択は要約から省略し、生のIDを表示しない',()=>{
 const summary=buildRuleSummary({type:'tsunami',regions:[],details:[]},choices);
 assert.equal(summary,'津波情報を、発表時に配信します。');
 assert.doesNotMatch(summary,/all|hokkaido/u);
});

test('気象・津波・雨雲レーダーを種類に合わせて要約する',()=>{
 assert.equal(buildRuleSummary({type:'weather',regions:['tohoku'],details:['warning'],weatherLevel:'4',warningLevel:'all',conditionLogic:'and'},choices),'東北地方で、緊急地震速報（警報）を、警戒レベル4以上の条件で配信します。');
 assert.equal(buildRuleSummary({type:'rain-radar',regions:['tohoku'],details:['all'],radarCondition:'rain-detected'},choices),'東北地方で、対象地方で降雨を検出したとき配信します。');
});
