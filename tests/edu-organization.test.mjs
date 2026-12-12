import test from 'node:test';
import assert from 'node:assert/strict';
import {directory} from '../edu-organization.mjs';

test('organization preserves display order, leadership and unique active assignments',()=>{
  const people=['head','B','A','waiting','inactive'].map(id=>({id,active:id!=='inactive'}));
  const view=directory(people,{leaderId:'head',teams:[
    {name:'운영팀',memberIds:['inactive','head','A','B']},
    {name:'기획팀',memberIds:['A','unknown']},
  ]});
  assert.equal(view.total,4);
  assert.equal(view.lead.id,'head');
  assert.deepEqual(view.groups.map(t=>t.name),['운영팀','기획팀','3팀','4팀']);
  assert.deepEqual(view.groups.map(t=>t.list.map(m=>m.id)),[['B','A'],[],[],[]]);
  assert.deepEqual(view.waiting.map(m=>m.id),['waiting']);
});

test('an unconfigured directory still exposes every active member',()=>{
  const view=directory([{id:'A'},{id:'B',active:false}]);
  assert.equal(view.lead,undefined);
  assert.equal(view.groups.length,4);
  assert.deepEqual(view.waiting.map(m=>m.id),['A']);
});
