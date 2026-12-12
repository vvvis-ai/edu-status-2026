import {
  api, escapeHtml as esc, formatDate, formatTime, formatBytes, showToast,
  openDialog, closeDialog, statusBadge, fetchStoredFile,
} from './edu-client.mjs';
import {
  getLatestSubmission, getStatus, getProgress, matchesPeriod, isNewCourse, attachmentDisposalLabel,
  MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_FILES, FILE_ACCEPT,
} from './edu-shared.mjs';


const $ = (id) => document.getElementById(id);
const state = {
  bootstrap: null, me: null, year: '', quarter: '', month: '', status: '', search: '',
  uploadCourse: null, files: [], saving: false, loading: false, localPreviews: new Map(), savedPreviewUrl: '', previewController: null,
};
const allowedExtensions = /\.(pdf|jpe?g|png|webp)$/i;
const typeLabels = { all: '아래 과목 모두 이수', one: '아래 과목 중 하나 이수', custom: '아래 이수 조건을 확인하세요' };


async function loadPage({ restore = true } = {}) {
  if (state.loading) return;
  state.loading = true;
  $('refreshButton').disabled = true;
  showPage('loadingState');
  try {
    state.bootstrap = await api('/bootstrap');
    if (restore && state.bootstrap.selectedMemberId) {
      try { state.me = await api('/me'); }
      catch (error) {
        if ([401, 403, 404].includes(error.status)) state.me = null;
        else throw error;
      }
    } else state.me = null;
    renderPage();
  } catch (error) {
    $('pageError').textContent = error.message;
    showPage('errorState');
  } finally {
    state.loading = false;
    $('refreshButton').disabled = false;
  }
}


async function selectMember(memberId, button) {
  if (state.loading) return;
  state.loading = true;
  button.disabled = true; $('refreshButton').disabled=true;
  try {
    await api('/member-session', { method: 'POST', body: { memberId } });
    state.me = await api('/me');
    state.year=''; filter=-1; term=''; state.quarter = ''; state.month = '';
    renderPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) { showToast(error.message, 'error'); }
  finally { state.loading = false; button.disabled = false; $('refreshButton').disabled=false; }
}

function configureFilters() {
  const years = [...new Set((state.me?.courses || []).map((course) => Number(course.year)))].filter(Number.isFinite).sort((a, b) => b - a);
  if (!state.year || !years.includes(Number(state.year))) {
    const currentYear = new Date().getFullYear();
    state.year = String(years.includes(currentYear) ? currentYear : years[0] || currentYear);
  }
  $('yearFilter').innerHTML = (years.length ? years : [Number(state.year)]).map((year) => `<option value="${year}">${year}년</option>`).join('');
  $('yearFilter').value = state.year;
  $('quarterFilter').value = state.quarter;
  $('monthFilter').value = state.month;

}

function personalStatus(course) { return getStatus(course, state.me.member, state.me.submissions || [], state.me.overrides || []); }

function deadlineBadge(course) {
  const deadline = course.submissionDeadline || course.deadline;
  if (!deadline) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(`${deadline}T00:00:00`) - today) / 86400000);
  if (!Number.isFinite(days) || course.archived || ['approved', 'exempt'].includes(personalStatus(course))) return '';
  if (days < 0) return '<span class="badge danger">제출기한 경과</span>';
  if (days === 0) return '<span class="badge danger">오늘 제출 마감</span>';
  return days <= 30 ? `<span class="badge warning">제출 D-${days}</span>` : '';
}

function periodLabel(course) {
  if (course.periodType === 'month') return `${course.year}년 ${course.periodValue}월`;
  if (course.periodType === 'quarter') return `${course.year}년 ${course.periodValue}분기`;
  return `${course.year}년 연간`;
}

function safeLink(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}


const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const icons={
 home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 time:'M3 12a9 9 0 1 0 3-6L3 9M3 4v5h5M12 7v5l3 2',
 date:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h1m3 0h1m3 0h1M8 17h1',
 up:'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6',right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',
 search:'M17 17l5 5M18 10a8 8 0 1 0-16 0 8 8 0 1 0 16 0',
 team:'M15 21v-2a6 5 0 0 0-12 0v2M9 3a4 4 0 1 0 .01 8A4 4 0 0 0 9 3M16 4q6 3 0 6M18 14q4 1 4 7',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 shield:'M12 2 3 6q0 13 9 16 9-3 9-16zM8 12l3 3 5-6',
 book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
 heart:'M12 21 3 12C-2 4 7 0 12 7 17 0 26 4 21 12z',
 chart:'M4 19V11m6 8V4m6 15v-6m5 6V7',pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z',
 done:'M4 12l5 5L20 6',arrow:'M4 12h16m-6-6 6 6-6 6',left:'M15 6l-6 6 6 6',star:'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z'
}
const ic=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'
const keys=['approved','pending','needs_revision','not_submitted','exempt']
const labels=['이수 완료','확인 중','보완 요청','미제출','면제']
const colors=['#386af6','#8757e5','#ec742f','#8194b7','#00a084']
function date(offset){const d=new Date(today);d.setDate(d.getDate()+offset);return d}
const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
const md=d=>(d.getMonth()+1)+'월 '+d.getDate()+'일'
const tabs={home:['home','나의 교육'],calendar:['date','마감 일정'],log:['time','제출 이력']}
const pill=(title,action,value,active)=>`<button data-action="${action}" data-value="${value}" aria-pressed="${active}">${title}</button>`
let page='names',term='',filter=-1,month,focusDay=0,team=-1,people=[],teams=[],courses=[],today
const index=c=>keys.indexOf(personalStatus(c))
const dayNumber=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000
const dueOrder=(a,b)=>(a.day??Infinity)-(b.day??Infinity)
const actionable=c=>!c.archived&&!c.certificateUploadsClosed&&[2,3].includes(index(c))
const tasks=()=>courses.filter(actionable).sort((a,b)=>Number(index(b)===2)-Number(index(a)===2)||dueOrder(a,b))
const groupCount=i=>courses.filter(c=>index(c)===i).length
const deadline=c=>c.day==null?'기한 없음':c.day===0?'오늘 마감':c.day<0?'기한 경과':'D-'+c.day
function showPage(view){
 for(const id of ['loadingState','errorState','content'])$(id).hidden=id!==view
 $('switch').hidden=view!=='content'||!state.me
 $('nav').hidden=view!=='content'
 if(view!=='content')$('switch').textContent=''
}
function navigate(p){
 page=p;filter=-1;term='';focusDay=0;team=-1
 if(p==='calendar')month=new Date(today.getFullYear(),today.getMonth(),1)
 renderPage();window.scrollTo(0,0)
}
function prepare(){
 today=new Date();today.setHours(12,0,0,0)
 const serverTime=state.me?.serverTime||state.bootstrap?.serverTime
 $('lastUpdated').textContent=serverTime?'마지막 확인 '+formatTime(serverTime):''
 if(!state.me){
  page='names';courses=[]; $('next').replaceChildren(); $('infoBody').replaceChildren(); $('historyContent').replaceChildren(); $('historyCourseName').textContent=''
  const chart=state.bootstrap.departmentChart,groups=new Map()
  for(const t of chart?.teams||[])for(const id of t.memberIds||[])groups.set(id,t.name)
  people=state.bootstrap.members.filter(m=>m.active!==false).map(m=>({...m,group:chart?.leaderId===m.id?'과장':groups.get(m.id)||m.team||'팀 미등록'}))
  teams=[...new Set(people.map(m=>m.group))]
  if(team>=teams.length)team=-1
  if($('memberCodeLabel'))$('memberCodeLabel').hidden=!state.bootstrap.memberCodeRequired
 }else{
  if(page==='names'){page='home';term='';filter=-1;team=-1}
  if($('memberCodeLabel'))$('memberCodeLabel').hidden=true
  configureFilters()
  courses=state.me.courses.filter(c=>c.published&&personalStatus(c)!=='not_target'&&(page!=='home'||matchesPeriod(c,state))).map((c,i)=>{
   const due=new Date((c.submissionDeadline||c.deadline)+'T12:00:00')
   const day=Number.isFinite(+due)?dayNumber(due)-dayNumber(today):null
   const icon=/개인정보|보안/.test(c.name)?'shield':/인권|장애|안전/.test(c.name)?'heart':/직장|조직/.test(c.name)?'team':'book'
   return {...c,i,day,icon}
  })
 }
 $('period').hidden=page!=='home'
 showPage('content')
}
function details(c){
 $('infoTitle').textContent='교육 상세 안내'
 $('infoBody').innerHTML=renderCourse(c)
 $('info').showModal()
 $('info').scrollTop=0
}
$('infoBody').addEventListener('click',event=>{
 const b=event.target.closest('[data-upload-course],[data-history-course]')
 if(!b)return
 $('info').close()
 if(b.dataset.uploadCourse)openUpload(b.dataset.uploadCourse)
 else openHistory(b.dataset.historyCourse)
})
function renderPage(){
 prepare()
 const person=state.me?.member||{name:''},namesPage=page==='names',home=page==='home'
 $('nav').innerHTML=namesPage?'':Object.entries(tabs).map(([p,[icon,title]])=>pill(ic(icon)+title,'nav',p,page===p)).join('')
 $('switch').hidden=namesPage
 $('switch').innerHTML=`<i class="avatar">${esc(person.name[0])}</i>${esc(person.name)} <span>이름 변경</span>${ic('down')}`
 $('welcome').hidden=namesPage
 $('hero').hidden=!home&&!namesPage
 document.body.dataset.page=page
 const n=tasks().length
 $('welcome').innerHTML=`<div><h1>${home?esc(person.name)+'님, 안녕하세요':tabs[page]?.[1]||''}</h1><p>${esc([person.team,person.position].filter(Boolean).join(' · '))}</p></div><div class="today">${ic('date')}${today.getFullYear()}년 ${md(today)} ${'일월화수목금토'[today.getDay()]}요일</div>`
 if(home){
   const p=getProgress(courses,person,state.me.submissions,state.me.overrides)
   const values=[p.approved,p.pending,p.needsRevision,p.total-p.approved-p.pending-p.needsRevision]
   $('summary').innerHTML=`<div class="eyebrow">${ic('chart')} 나의 교육 이수율</div><div class="rate">${p.total?p.percent:'–'}<small>%</small><span>${p.total}개 중 ${p.approved}개 완료</span></div>
   <div class="strip">${values.map((v,i)=>v?`<i style="flex:${v};background:${colors[i]}"></i>`:'').join('')}</div>
   <div class="metrics">${values.map((v,i)=>`<button data-action="status" data-value="${i}"><span><i style="background:${colors[i]}"></i>${labels[i]}</span><b>${v}</b>개</button>`).join('')}</div>`
   $('next').innerHTML=`<div class="line"><h2>지금 할 일 <em>${n}</em></h2>${n>3?'<button data-action="allTasks">전체 보기 ›</button>':'<button aria-label="마감 일정 보기" data-action="nav" data-value="calendar">'+ic('right')+'</button>'}</div>`+(n?tasks().slice(0,3).map(c=>`<button class="due" data-action="info" data-value="${c.i}"><span class="day ${c.day!=null&&c.day<=3?'hot':''}">${deadline(c)}</span><span>${esc(c.name)}<small>${c.day==null?'':md(date(c.day))+' · '}${index(c)===2?'보완 요청':'제출 마감'}</small></span>${ic('right')}</button>`).join(''):`<div class="clear">${ic('done')}${p.total===0?'선택한 기간에 대상 교육이 없습니다.':p.approved===p.total?'모든 대상 교육을 이수했어요.':'제출할 수료증이 없습니다.'}</div>`)
   model.update(values)
 }
 if(namesPage){
   $('summary').innerHTML=`<div class="eyebrow">${ic('book')} 부서 교육 안내</div><h1>내 교육을 한눈에</h1><p>본인 이름을 선택해 교육 일정을 확인하고 <br>수료증을 제출하세요.</p>${search('이름 또는 팀 검색')}`
   model.update(null)
 }
 const heading={home:'교육 목록',names:'이름 선택',calendar:'제출 마감일',log:'제출·검토 내역'}[page]
 $('toolbar').innerHTML=`<h2>${heading} <em id="total"></em></h2>`+(home||page==='log'?search('교육명 검색'):'')
 $('options').innerHTML=''
 drawList()
}
function search(hint){return `<label class="find">${ic('search')}<input id="search" type="search" autocomplete="off" aria-label="${hint}" placeholder="${hint}" value="${esc(term)}"></label>`}
function drawList(){
 const q=term.trim().toLowerCase(),home=page==='home'
 let items=[],markup=''
 if(page==='names'){
   $('options').innerHTML=['전체',...teams.map(esc)].map((v,i)=>pill(v,'team',i-1,team===i-1)).join('')
   items=people.filter(m=>(team<0||m.group===teams[team])&&[m.name,m.team,m.position,m.group].join(' ').toLowerCase().includes(q))
   markup=items.map(m=>`<button class="person" data-action="select" data-value="${people.indexOf(m)}"><i class="avatar" style="--tone:${colors[teams.indexOf(m.group)%colors.length]}">${esc(m.name[0])}</i><span>${esc(m.name)}<small>${esc([m.group,m.position].filter(Boolean).join(' · '))}</small></span>${ic('right')}</button>`).join('')
 }else if(page==='calendar'){calendar();return}
 else{
   const sorted=[2,3,1,0,4]
   items=courses.filter(c=>c.name.toLowerCase().includes(q))
   if(home){
     $('options').innerHTML=[-1,...sorted].map(i=>pill((labels[i]||'전체')+' <span>'+(i<0?courses.length:groupCount(i))+'</span>','filter',i,filter===i)).join('')
     items=items.filter(c=>filter<0||index(c)===filter).sort((a,b)=>sorted.indexOf(index(a))-sorted.indexOf(index(b))||dueOrder(a,b))
     markup=items.map(courseRow).join('')
   }else{
     const courseIds=new Set(items.map(c=>c.id));items=state.me.submissions.filter(s=>courseIds.has(s.courseId)).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt))
     markup=items.map(s=>{const c=courses.find(c=>c.id===s.courseId);return `<button class="logline" data-action="history" data-value="${c.i}">${tile(c)}<span>${esc(c.name)}<small>${formatTime(s.submittedAt)} · ${esc(s.revision||1)}차 제출</small></span>${statusBadge(s.status)}${ic('right')}</button>`}).join('')
   }
 }
 $('total').textContent=items.length
 $('list').innerHTML=markup||'<p class="empty-state">조건에 맞는 항목이 없습니다.</p>'
}
function tile(c){return `<i class="tile" style="--tone:${['#3262ef','#8854da','#049b88','#eb8130','#df537d'][c.i%5]}">${ic(c.icon)}</i>`}
function action(c){const i=index(c);if((i===2||i===3)&&!actionable(c))return `<button class="button secondary" data-action="info" data-value="${c.i}">상세 안내</button>`;return `<button class="button ${i===2||i===3?'primary':'secondary'}" data-action="${i===2||i===3?'upload':i===4?'info':'history'}" data-value="${c.i}">${i===2||i===3?ic('up'):''}${['이수 내역','접수 확인','보완 제출','수료증 제출','면제 안내'][i]}</button>`}
function courseRow(c){
 const i=index(c)
 return `<article class="course"><button class="name" data-action="info" data-value="${c.i}">${tile(c)}<span>${esc(c.name)}<small>${esc([c.site,periodLabel(c),c.archived?'보관된 교육':isNewCourse(c)?'신규':''].filter(Boolean).join(' · '))}</small></span></button><div class="datecol">${actionable(c)&&c.day!=null?`<span class="day ${c.day!=null&&c.day<=3?'hot':''}">${deadline(c)}</span>`:''}${i===4?'제출 불필요':c.day==null?'기한 없음':md(date(c.day))+' 마감'}</div><div>${statusBadge(personalStatus(c))}</div>${action(c)}<button aria-label="${esc(c.name)} 상세 보기" data-action="info" data-value="${c.i}">${ic('right')}</button></article>`
}
function calendar(){
 const yr=month.getFullYear(),mo=month.getMonth()
 const arr=courses.filter(c=>c.day!=null&&index(c)!==4&&date(c.day).getMonth()===mo&&date(c.day).getFullYear()===yr).sort((a,b)=>a.day-b.day)
 const picked=arr.filter(c=>!focusDay||date(c.day).getDate()===focusDay)
 $('total').textContent=arr.length
 const cells=Array.from({length:new Date(yr,mo+1,0).getDate()},(_,i)=>{
 const a=arr.filter(c=>date(c.day).getDate()===i+1)
 return `<button data-action="day" data-value="${i+1}" class="${iso(new Date(yr,mo,i+1))===iso(today)?'current':''}" aria-pressed="${focusDay===i+1}" aria-label="${i+1}일 마감 ${a.length}건">${i+1}<span>${a.slice(0,4).map(c=>'<i style="background:'+colors[index(c)]+'"></i>').join('')}</span></button>`}).join('')
 $('list').innerHTML=`<div class="calendar"><div><div class="line"><button data-action="month" data-value="-1" aria-label="이전 달">${ic('left')}</button><b>${yr}년 ${mo+1}월</b><button data-action="month" data-value="1" aria-label="다음 달">${ic('right')}</button></div><div class="days">${[...'일월화수목금토'].map(s=>'<small>'+s+'</small>').join('')}${'<div></div>'.repeat(month.getDay())}${cells}</div><div class="legend">${labels.slice(0,4).map((v,i)=>'<span><i style="background:'+colors[i]+'"></i>'+v+'</span>').join('')}</div></div>
 <div><div class="line"><h3>${focusDay?focusDay+'일':'이번 달 전체'} · ${picked.length}건</h3><button data-action="day" data-value="0">전체 보기</button></div>${picked.map(c=>`<button class="logline" data-action="info" data-value="${c.i}"><b>${date(c.day).getDate()}일</b><span>${esc(c.name)}</span>${statusBadge(personalStatus(c))}${ic('right')}</button>`).join('')||'<p class="empty-state">마감 예정인 교육이 없습니다.</p>'}</div></div>`
}
function status(i){
 filter=filter===i?-1:i;term='';$('search').value='';drawList()
 $('workspace').scrollIntoView({behavior:reduce?'instant':'smooth'})
}
document.addEventListener('input',e=>{if(e.target.id==='search'){term=e.target.value;drawList()}})
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-action]');if(!b||state.loading||state.saving||!state.bootstrap)return
 const a=b.dataset.action,v=b.dataset.value,k=+v,c=courses[k]
 if($('info').open)$('info').close()
 switch(a){
 case 'start':navigate(page==='names'?'names':'home');break
 case 'nav':navigate(v);break
 case 'names':changeMember();break
 case 'select':selectMember(people[k].id,b);break
 case 'pause':model.toggle();break
 case 'info':details(c);break
 case 'upload':openUpload(c.id);break
 case 'history':openHistory(c.id);break
 case 'month':month=new Date(month.getFullYear(),month.getMonth()+k,1);focusDay='';calendar();break
 case 'day':focusDay=focusDay===k?'':k;calendar();break
 case 'allTasks':{
   $('infoTitle').textContent='지금 할 일'
   $('infoBody').innerHTML=tasks().map(c=>`<button class="logline" data-action="info" data-value="${c.i}"><b>${deadline(c)}</b><span>${esc(c.name)}</span>${statusBadge(personalStatus(c))}${ic('right')}</button>`).join('')
   $('info').showModal();$('info').scrollTop=0;break
 }
 case 'status':status(k);break
 case 'team':team=k;drawList();$('options').children[k+1].focus({preventScroll:true});break
 case 'filter':filter=k;drawList();$('options').querySelector('[aria-pressed=true]').focus({preventScroll:true});break
 }
})


function renderCourse(course) {
  const status = personalStatus(course);
  const latest = getLatestSubmission(state.me.submissions || [], state.me.member.id, course.id);
  const link = safeLink(course.url);
  const canSubmit = !course.archived && !course.certificateUploadsClosed && ['not_submitted', 'pending', 'needs_revision'].includes(status);
  const submitLabel = status === 'needs_revision' ? '보완하여 다시 제출' : status === 'pending' ? '수료증 다시 제출' : '수료증 제출';
  const details = Array.isArray(course.details) ? course.details : [];
  return `<article class="course-card" data-course-id="${esc(course.id)}">
    <div class="course-badges">${statusBadge(status)}<span class="badge muted">${esc(periodLabel(course))}</span>${course.archived ? '<span class="badge muted">보관된 교육</span>' : isNewCourse(course) ? '<span class="badge info">신규 교육</span>' : ''}${deadlineBadge(course)}</div>
    <h3>${esc(course.name)}</h3><div class="muted">${esc(course.site || '교육 사이트 안내를 확인하세요')}${course.requestDepartment ? ` · 요청부서 ${esc(course.requestDepartment)}` : ''}</div>
    <div class="course-meta"><span>수강기한 <strong>${esc(formatDate(course.deadline))}</strong></span><span>제출기한 <strong>${esc(formatDate(course.submissionDeadline || course.deadline))}</strong></span></div>
    ${details.length || course.requirementNote ? `<div class="course-details"><strong>${esc(typeLabels[course.requirement] || typeLabels.custom)}</strong>${details.length ? `<ul>${details.map((detail) => `<li>${esc(detail)}</li>`).join('')}</ul>` : ''}${course.requirementNote ? `<p class="description-text">${esc(course.requirementNote)}</p>` : ''}</div>` : ''}
    ${course.description ? `<p class="description-text">${esc(course.description)}</p>` : ''}
    ${status === 'needs_revision' && latest?.reviewNote ? `<div class="revision-note"><strong>담당자 보완 요청</strong><br>${esc(latest.reviewNote)}</div>` : ''}
    ${status === 'exempt' ? '<p class="notice">이 교육은 면제 처리되어 제출하지 않아도 됩니다.</p>' : ''}
    ${course.archived ? '<p class="notice">보관된 교육입니다. 교육 안내와 제출·검토 이력을 확인할 수 있습니다.</p>' : ''}
    ${course.certificateUploadsClosed && !latest ? '<p class="muted">교육연도가 지나 첨부파일 제출이 종료되었습니다.</p>' : ''}
    <div class="course-actions">${link ? `<a class="button secondary" href="${esc(link)}" target="_blank" rel="noopener noreferrer">수강하러 가기 ↗</a>` : ''}${canSubmit ? `<button type="button" class="button primary" data-upload-course="${esc(course.id)}">${submitLabel}</button>` : ''}<button type="button" class="button ghost" data-history-course="${esc(course.id)}">제출·검토 이력</button></div>
    ${latest ? `<div class="submission-receipt">최근 접수 ${esc(formatTime(latest.submittedAt))} · 수료일 ${esc(formatDate(latest.completedOn))} · ${esc(attachmentDisposalLabel(latest) || `파일 ${latest.files?.length || 0}개`)}${latest.reviewedAt ? `<br>검토 ${esc(formatTime(latest.reviewedAt))}` : ''}</div>` : status === 'approved' ? '<div class="submission-receipt">담당자가 확인한 기존 이수 내역입니다.</div>' : ''}
  </article>`;
}


function releaseFiles() {
  for (const value of state.localPreviews.values()) URL.revokeObjectURL(value);
  state.localPreviews.clear(); state.files = [];
}

function showUploadError(message) { $('uploadError').textContent = message; $('uploadError').hidden = !message; }

function openUpload(courseId) {
  const course = state.me?.courses.find((item) => item.id === courseId);
  if (!course || course.archived || course.certificateUploadsClosed || !['not_submitted', 'pending', 'needs_revision'].includes(personalStatus(course))) return;
  releaseFiles(); state.uploadCourse = course;
  $('uploadForm').reset(); showUploadError(''); $('uploadProgress').hidden = true;
  $('uploadCourseName').textContent = `${state.me.member.name} · ${course.name}`;
  const latest = getLatestSubmission(state.me.submissions || [], state.me.member.id, course.id);
  $('uploadTitle').textContent = latest ? '수료증 다시 제출' : '수료증 제출';
  $('completedOn').value = latest?.completedOn || ''; $('completedOn').max = localToday();
  $('resubmitNotice').hidden = !latest;
  $('resubmitNotice').textContent = latest?.status === 'needs_revision'
    ? `보완 요청: ${latest.reviewNote || '제출 내용을 확인해 주세요.'} 새로 제출할 파일을 모두 선택해 주세요. 이전 제출본은 이력으로 보관됩니다.`
    : '새로 제출할 파일을 모두 선택해 주세요. 새 제출본이 검토 대상이 되며 이전 제출본은 이력으로 보관됩니다.';
  $('certificateFiles').accept = typeof FILE_ACCEPT === 'string' ? FILE_ACCEPT : 'application/pdf,image/jpeg,image/png,image/webp';
  renderUploadFiles(); openDialog($('uploadDialog'));
}


function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addFiles(incoming) {
  if (state.saving) return;
  const additions = []; const errors = [];
  const existingKeys = new Set(state.files.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
  let total = state.files.reduce((sum, file) => sum + file.size, 0);
  for (const file of [...incoming]) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (existingKeys.has(key)) continue;
    if (!allowedExtensions.test(file.name) || (file.type && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))) { errors.push(`${file.name}: PDF·JPG·PNG·WebP 파일만 제출할 수 있습니다.`); continue; }
    if (!file.size) { errors.push(`${file.name}: 비어 있는 파일입니다.`); continue; }
    if (file.size > MAX_FILE_BYTES) { errors.push(`${file.name}: 파일당 ${formatBytes(MAX_FILE_BYTES)} 이하여야 합니다.`); continue; }
    if (state.files.length + additions.length >= MAX_FILES) { errors.push(`한 번에 최대 ${MAX_FILES}개 파일을 제출할 수 있습니다.`); break; }
    if (total + file.size > MAX_TOTAL_BYTES) { errors.push(`전체 파일 합계는 ${formatBytes(MAX_TOTAL_BYTES)} 이하여야 합니다.`); continue; }
    additions.push(file); existingKeys.add(key); total += file.size;
  }
  state.files.push(...additions); showUploadError([...new Set(errors)].join('\n')); renderUploadFiles();
}

function renderUploadFiles() {
  $('capacity').value=state.files.reduce((sum,file)=>sum+file.size,0)/MAX_TOTAL_BYTES*100;
  $('uploadFileList').innerHTML = state.files.map((file, index) => `<div class="upload-file"><div class="file-name">${esc(file.name)}<small>${esc(formatBytes(file.size))}</small></div><div class="file-tools"><button type="button" class="button secondary" data-preview-local="${index}" ${state.saving ? 'disabled' : ''}>미리보기</button><button type="button" class="button ghost" data-remove-file="${index}" aria-label="${esc(file.name)} 선택 해제" ${state.saving ? 'disabled' : ''}>삭제</button></div></div>`).join('');
  $('uploadTotal').textContent = state.files.length ? `${state.files.length}개 선택 · 합계 ${formatBytes(state.files.reduce((sum, file) => sum + file.size, 0))}` : '선택한 파일이 없습니다.';
}

function fileUrl(fileId) { return `/api/files/${encodeURIComponent(fileId)}`; }

function previewFile(file, url) {
  $('previewFileName').textContent = file.name;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  $('previewContent').innerHTML = isPdf
    ? `<iframe class="preview-frame" title="${esc(file.name)} PDF 미리보기" src="${esc(url)}"></iframe>`
    : `<img class="preview-frame" alt="${esc(file.name)} 미리보기" src="${esc(url)}">`;
  if (!isPdf) $('previewContent').querySelector('img').addEventListener('error', (event) => {
    const message = document.createElement('p'); message.className = 'inline-error'; message.setAttribute('role', 'alert');
    message.textContent = '미리보기를 불러오지 못했습니다. 파일을 내려받아 확인해 주세요.';
    event.target.replaceWith(message);
  });
  const actions = document.createElement('p');
  const download = document.createElement('a'); download.className = 'button secondary'; download.href = url; download.download = file.name; download.textContent = '파일 내려받기';
  actions.append(download); $('previewContent').append(actions);
  if (isPdf) {
    const message = document.createElement('p'); message.className = 'muted';
    message.textContent = 'PDF가 표시되지 않으면 파일을 내려받아 확인해 주세요.'; $('previewContent').append(message);
  }
  openDialog($('previewDialog'));
}

function closeUpload() {
  if (state.saving) return;
  closeDialog($('uploadDialog')); releaseFiles(); state.uploadCourse = null;
}

async function submitUpload(event) {
  event.preventDefault();
  if (state.saving || !state.uploadCourse) return;
  showUploadError('');
  if (!$('uploadForm').reportValidity()) return;
  if (!state.files.length) { showUploadError('제출할 수료증 파일을 선택해 주세요.'); $('dropArea').focus(); return; }
  if ($('completedOn').value > localToday()) { showUploadError('수료일은 오늘 이후 날짜로 입력할 수 없습니다.'); return; }
  const body = new FormData();
  body.set('courseId', state.uploadCourse.id); body.set('expectedMemberId', state.me.member.id); body.set('completedOn', $('completedOn').value); body.set('comment', $('submissionComment').value.trim());
  for (const file of state.files) body.append('files', file, file.name);
  state.saving = true;
  for (const id of ['submitCertificate', 'cancelUpload', 'closeUpload', 'completedOn', 'submissionComment']) $(id).disabled = true;
  $('uploadProgress').hidden = false; renderUploadFiles();
  try {
    const result = await api('/submissions', { method: 'POST', body });
    if (!result.submission?.id) throw new Error('서버 접수 결과를 확인하지 못했습니다. 새로고침하여 제출 이력을 확인해 주세요.');
    state.me.submissions = [...(state.me.submissions || []), result.submission];
    state.me.overrides = (state.me.overrides || []).filter((item) => item.courseId !== result.submission.courseId || item.memberId !== result.submission.memberId);
    state.me.serverTime = result.submission.submittedAt;
    state.saving = false; closeUpload(); filter=-1; term=''; renderPage();
    showToast(`수료증이 접수되었습니다. 담당자 확인 후 이수 내역에 반영됩니다. (${formatTime(result.submission.submittedAt)})`);
    try { state.me = await api('/me'); renderPage(); }
    catch { showToast('접수는 완료되었습니다. 최신 현황을 확인하려면 새로고침해 주세요.', 'info'); }
  } catch (error) { showUploadError(error.status ? error.message : `${error.message}\n연결이 끊겼다면 새로고침하여 제출 이력을 확인한 후 다시 시도해 주세요.`); }
  finally {
    state.saving = false;
    for (const id of ['submitCertificate', 'cancelUpload', 'closeUpload', 'completedOn', 'submissionComment']) $(id).disabled = false;
    $('uploadProgress').hidden = true; renderUploadFiles();
  }
}

function openHistory(courseId) {
  const course = state.me.courses.find((item) => item.id === courseId);
  if (!course) return;
  $('historyCourseName').textContent = course.name;
  const entries = (state.me.submissions || []).filter((item) => item.courseId === courseId && item.memberId === state.me.member.id).sort((a, b) => (b.revision || 0) - (a.revision || 0) || String(b.submittedAt).localeCompare(String(a.submittedAt)) || b.id.localeCompare(a.id));
  const override = (state.me.overrides || []).find((item) => item.courseId === courseId && item.memberId === state.me.member.id);
  let html = override ? `<div class="notice"><strong>담당자 처리</strong> ${statusBadge(override.status)}<p>${esc(override.reason)}</p><small>${esc(formatTime(override.updatedAt))}</small></div>` : '';
  if (!entries.length) html += `<div class="empty-state">${personalStatus(course) === 'approved' ? '담당자가 확인한 기존 이수 내역입니다. 등록된 수료증 파일은 없습니다.' : '아직 제출한 수료증이 없습니다.'}</div>`;
  else html += entries.map((entry, index) => {
    const disposalLabel = attachmentDisposalLabel(entry);
    const attachments = disposalLabel ? `<p class="muted">${esc(disposalLabel)}</p>` : (entry.files || []).map(file => `<button type="button" class="button secondary" data-preview-saved="${esc(file.id)}">${esc(file.name)} · ${esc(formatBytes(file.size))}</button>`).join('');
    return `<article class="history-entry"><div class="row">${statusBadge(entry.status)}${index === 0 ? '<span class="badge info">최근 제출</span>' : ''}</div><p><strong>접수</strong> ${esc(formatTime(entry.submittedAt))}<br><strong>수료일</strong> ${esc(formatDate(entry.completedOn))}</p>${entry.comment ? `<p class="description-text"><strong>전달 내용</strong><br>${esc(entry.comment)}</p>` : ''}${entry.reviewedAt ? `<p class="muted">검토 ${esc(formatTime(entry.reviewedAt))}</p>` : ''}${entry.reviewNote ? `<div class="${entry.status === 'needs_revision' ? 'revision-note' : 'notice'}"><strong>담당자 검토 의견</strong><br>${esc(entry.reviewNote)}</div>` : ''}<div class="history-files">${attachments}</div></article>`;
  }).join('');
  $('historyContent').innerHTML = html; openDialog($('historyDialog'));
}

function selectedSavedFile(fileId) {
  for (const entry of state.me?.submissions || []) { const file = entry.files?.find((item) => item.id === fileId); if (file) return file; }
  return null;
}


$('refreshButton').addEventListener('click', () => loadPage());
$('retryButton').addEventListener('click', () => loadPage());
async function changeMember() {
  if (state.loading || state.saving) return;
  state.loading=true; $('refreshButton').disabled=true;
  try { await api('/member-session', { method: 'DELETE' }); state.me=null;state.year='';state.month='';state.quarter='';navigate('names'); }
  catch (error) { showToast(error.message, 'error'); }
  finally {state.loading=false; $('refreshButton').disabled=false;}
}
for (const [id, key] of [['yearFilter', 'year'], ['quarterFilter', 'quarter'], ['monthFilter', 'month']]) {
  $(id).addEventListener('change', (event) => {
    state[key] = event.target.value;
    if (key === 'quarter') { state.month = ''; $('monthFilter').value = ''; }
    if (key === 'month') { state.quarter = ''; $('quarterFilter').value = ''; }
    term=''; filter=-1;renderPage();
  });
}
$('monthFilter').insertAdjacentHTML('beforeend', Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join(''));

$('dropArea').addEventListener('click', () => { if (!state.saving) $('certificateFiles').click(); });
$('dropArea').addEventListener('keydown', (event) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); if (!state.saving) $('certificateFiles').click(); } });
let dragDepth = 0;
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
  $('dropArea').addEventListener(type, (event) => {
    event.preventDefault(); event.stopPropagation(); if (state.saving) return;
    if (type === 'dragenter') dragDepth += 1;
    if (type === 'dragleave') dragDepth = Math.max(0, dragDepth - 1);
    if (type === 'drop') { dragDepth = 0; addFiles(event.dataTransfer?.files || []); }
    $('dropArea').classList.toggle('dragging', type === 'dragover' || dragDepth > 0);
  });
}
$('uploadDialog').addEventListener('dragover', (event) => event.preventDefault());
$('uploadDialog').addEventListener('drop', (event) => event.preventDefault());
$('certificateFiles').addEventListener('change', (event) => { addFiles(event.target.files); event.target.value = ''; });
$('uploadFileList').addEventListener('click', (event) => {
  const remove = event.target.closest('[data-remove-file]'); const preview = event.target.closest('[data-preview-local]');
  if (remove && !state.saving) {
    const file = state.files[Number(remove.dataset.removeFile)]; const url = state.localPreviews.get(file);
    if (url) URL.revokeObjectURL(url);
    state.localPreviews.delete(file); state.files.splice(Number(remove.dataset.removeFile), 1); renderUploadFiles();
  } else if (preview && !state.saving) {
    const file = state.files[Number(preview.dataset.previewLocal)];
    if (!state.localPreviews.has(file)) state.localPreviews.set(file, URL.createObjectURL(file));
    previewFile(file, state.localPreviews.get(file));
  }
});
$('uploadForm').addEventListener('submit', submitUpload);
$('closeUpload').addEventListener('click', closeUpload); $('cancelUpload').addEventListener('click', closeUpload);
$('uploadDialog').addEventListener('cancel', (event) => { event.preventDefault(); closeUpload(); });
$('closeHistory').addEventListener('click', () => closeDialog($('historyDialog')));
$('closePreview').addEventListener('click', () => closeDialog($('previewDialog')));
$('previewDialog').addEventListener('close', () => {
  $('previewContent').innerHTML = '';
  state.previewController?.abort();
  state.previewController = null;
  if (state.savedPreviewUrl) URL.revokeObjectURL(state.savedPreviewUrl);
  state.savedPreviewUrl = '';
});
$('historyContent').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-preview-saved]'); if (!button) return;
  const file = selectedSavedFile(button.dataset.previewSaved); if (!file) return;
  button.disabled = true;
  state.previewController?.abort();
  const controller = new AbortController();
  state.previewController = controller;
  $('previewFileName').textContent = file.name;
  $('previewContent').innerHTML = '<p class="empty-state" role="status">수료증 파일을 불러오고 있습니다.</p>';
  openDialog($('previewDialog'));
  try {
    const response = await fetchStoredFile(fileUrl(file.id), {signal: controller.signal, onRetry: () => {
      if (state.previewController === controller && $('previewDialog').open) $('previewContent').innerHTML = '<p class="empty-state" role="status">파일을 저장소에 반영 중입니다. 잠시 후 다시 확인합니다.</p>';
    }});
    const blob = await response.blob();
    if (!($('previewDialog').open) || state.previewController !== controller) return;
    if (state.savedPreviewUrl) URL.revokeObjectURL(state.savedPreviewUrl);
    state.savedPreviewUrl = URL.createObjectURL(blob);
    previewFile(file, state.savedPreviewUrl);
  } catch (error) {
    if (error.name !== 'AbortError' && state.previewController === controller && $('previewDialog').open) $('previewContent').innerHTML = `<p class="inline-error" role="alert">${esc(error.message)}</p>`;
  } finally {
    if (state.previewController === controller) state.previewController = null;
    button.disabled = false;
  }
});
window.addEventListener('beforeunload', (event) => { if (state.saving) { event.preventDefault(); event.returnValue = ''; } });


let graphic,chartValues=null
const model={
 update(values){
  chartValues=values
  if(graphic){graphic.update(values);return}
  $('pause').hidden=true
  const total=values?.reduce((a,b)=>a+b,0)
  $('model').innerHTML=total?'<div class="fallback" style="--rate:'+values[0]/total*100+'%"></div>':ic('book')
 },
 toggle(){graphic?.toggle()}
}
async function loadGraphic(){
 if(!window.WebGL2RenderingContext)return
 try{
  const [T,{illustration}]=await Promise.all([import('./vendor/edu-three.mjs'),import('./edu-member-scene.mjs')])
  $('model').replaceChildren()
  $('pause').hidden=false
  graphic=illustration(T,{$,ic,colors,labels,status,reduce})
  graphic.update(chartValues)
 }catch{graphic=null;model.update(chartValues)}
}
$('dropArea').firstElementChild.insertAdjacentHTML('afterbegin',ic('up'))
$('dropArea').insertAdjacentHTML('afterend','<progress max="100" value="0" id="capacity" aria-label="총 첨부 용량"></progress>')
void loadPage()
void loadGraphic()

