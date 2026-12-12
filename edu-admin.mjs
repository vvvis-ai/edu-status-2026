import {createOverview} from './edu-overview.mjs';
import {
  api, escapeHtml as e, formatDate, formatTime, formatBytes, showToast,
  openDialog, closeDialog, downloadFile, downloadXlsx, statusBadge, fetchStoredFile,
} from './edu-client.mjs';
import {
  getLatestSubmission, getStatus, getProgress, matchesPeriod,
  isNewCourse, STATUS_LABELS, attachmentDisposalLabel,
} from './edu-shared.mjs';
import {departmentMarkup} from './edu-department.mjs';
import {initCertificateImport} from './edu-certificate-import.mjs';

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
let data = {courses: [], members: [], submissions: [], overrides: [], audit: []};
let currentTab = 'overview';
let editingCourse = null;
let editingMember = null;
let memberExemptions = null;
let downloadCourseId = null;
let reviewSubmissionId = null;
let previewController = null;
let previewUrl = '';
let memberOrderDraft = [];
let memberOrderVersion = 0;
let memberOrderBusy = false;
let memberOrderDraggingId = null;
let memberOrderRendering = false;
let departmentChartDraft = null;
let departmentChartVersion = 0;
let departmentActiveIds = [];
let departmentChartBusy = false;
let certificateDisposal = null;
let loading = false;
let fileAccess = {entries:[],nextCursor:null,fileId:'',loaded:false,loading:false,error:''};

function setError(element, message) { element.textContent = message || ''; element.hidden = !message; }
function busy(button, active, label) {
  if (active) { button.dataset.originalLabel = button.textContent; button.textContent = label || '처리 중…'; }
  else button.textContent = button.dataset.originalLabel || button.textContent;
  button.disabled = active;
}
function periodOptions() {
  const [kind, value] = $('#periodFilter').value.split(':');
  return {year: Number($('#yearFilter').value), month: kind === 'm' ? Number(value) : undefined, quarter: kind === 'q' ? Number(value) : undefined};
}
function includesQuery(...values) { const term = $('#adminSearch').value.trim().toLocaleLowerCase(); return !term || values.some(value => String(value || '').toLocaleLowerCase().includes(term)); }
function periodCourses() { return data.courses.filter(course => matchesPeriod(course, periodOptions())).sort((a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name, 'ko')); }
function publishedCourses() { return periodCourses().filter(course => course.published && !course.archived); }
function courseName(courseId) { return data.courses.find(course => course.id === courseId)?.name || '교육 미상'; }
function latestSubmissions() { return data.submissions.filter(submission => getLatestSubmission(data.submissions, submission.memberId, submission.courseId)?.id === submission.id); }
function statusLabel(status) { return STATUS_LABELS[status] || status; }
function periodLabel(course) {
  if (course.periodType === 'month') return `${course.year}년 ${course.periodValue}월`;
  if (course.periodType === 'quarter') return `${course.year}년 ${course.periodValue}분기`;
  return `${course.year}년 연간`;
}
function visibilityBadge(course) {
  if (course.archived) return '<span class="badge muted">보관</span>';
  return course.published ? '<span class="badge success">공개</span>' : '<span class="badge muted">임시저장</span>';
}
function updateYearOptions() {
  const previous = Number($('#yearFilter').value) || new Date().getFullYear();
  const years = [...new Set([new Date().getFullYear(), previous, ...data.courses.map(course => course.year)])].sort((a, b) => b - a);
  $('#yearFilter').innerHTML = years.map(year => `<option value="${year}">${year}년</option>`).join('');
  $('#yearFilter').value = String(previous);
}

async function loadData({toast = false} = {}) {
  if (loading) return;
  loading = true;
  $('#refreshButton').disabled = true;
  setError($('#connectionError'), '');
  try {
    const response = await api('/admin/data');
    for (const key of ['courses', 'members', 'submissions', 'overrides', 'audit']) {
      if (!Array.isArray(response[key])) throw new Error('서버 응답을 확인할 수 없습니다. 새로고침 후 다시 시도해 주세요.');
    }
    data = response;
    updateYearOptions(); render();
    if (currentTab === 'audit' && $('#auditTypeFilter').value === 'files') void loadFileAccess();
    $('#updatedAt').textContent = `마지막 확인: ${formatTime(response.serverTime || new Date().toISOString())}`;
    $('#loadingState').hidden = true;
    $('#adminContent').hidden = false;
    if (toast) showToast('최신 현황을 불러왔습니다.');
  } catch (error) {
    setError($('#connectionError'), `현황을 불러오지 못했습니다. ${error.message}`);
    $('#loadingState').hidden = true;
    if (error.status === 401) showLogin();
    throw error;
  } finally { loading = false; $('#refreshButton').disabled = false; }
}
function showLogin() { $('#dashboard').hidden = true; $('#loginScreen').hidden = false; $('#passwordInput').value = ''; }
async function enterDashboard() { $('#loginScreen').hidden = true; $('#dashboard').hidden = false; await loadData(); }

let updateOverview;
function renderStats() {
  const courses = publishedCourses();
  const members = data.members.filter(member => member.active);
  let total = 0, approved = 0;
  members.forEach(member => { const progress = getProgress(courses, member, data.submissions, data.overrides); total += progress.total; approved += progress.approved; });
  const ids = new Set(periodCourses().map(course => course.id));
  const pending = latestSubmissions().filter(submission => ids.has(submission.courseId) && submission.status === 'pending').length;
  $('#pendingCount').textContent = String(pending);
  if(currentTab==='overview'){
    updateOverview ??= createOverview($('#view-overview'),{
      record: openRecord, review: openReview,
      go(tab){
        $('#adminSearch').value='';
        $('#reviewStatusFilter').value='pending';
        switchTab(tab,true); renderReview();renderStatus();
      }
    });
    updateOverview(data,courses,latestSubmissions().filter(s=>ids.has(s.courseId)&&s.status==='pending'));
  }
  const stats = [
    {label: '확인 대기 수료증', value: pending, unit: '건', note: '각 부서원의 최신 제출 기준', color: '#b47712'},
    {label: '공개된 교육', value: courses.length, unit: '개', note: '선택한 기간의 진행 교육', color: '#6250c8'},
    {label: '전체 이수율', value: total ? Math.round(approved / total * 100) : 0, unit: '%', note: `대상 ${total}건 중 ${approved}건 승인`, color: '#1d8c70'},
    {label: '재직 부서원', value: members.length, unit: '명', note: '전출 기록은 별도로 보관', color: '#516179'},
  ];
  $('#statsGrid').innerHTML = stats.map(stat => `<div class="admin-stat"><span class="muted">${stat.label}</span><strong class="stat-value" style="color:${stat.color}">${stat.value}<span style="font-size:16px;margin-left:4px">${stat.unit}</span></strong><p>${stat.note}</p></div>`).join('');
}
function renderReview() {
  const ids = new Set(periodCourses().map(course => course.id));
  const selectedStatus = $('#reviewStatusFilter').value;
  const rows = latestSubmissions().filter(submission => {
    const member = data.members.find(item => item.id === submission.memberId);
    const course = data.courses.find(item => item.id === submission.courseId);
    return ids.has(submission.courseId) && (selectedStatus === 'all' || submission.status === selectedStatus) && includesQuery(member?.name, member?.team, course?.name, course?.requestDepartment);
  }).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  $('#reviewTableBody').innerHTML = rows.map(submission => {
    const member = data.members.find(item => item.id === submission.memberId);
    return `<tr><td><strong>${e(member?.name || '이름 미상')}</strong><span class="subline">${e([member?.team, member?.position].filter(Boolean).join(' · ') || '팀·직급 미등록')}</span></td><td class="course-title"><strong>${e(courseName(submission.courseId))}</strong><span class="subline">수료일 ${formatDate(submission.completedOn)}</span></td><td>${formatTime(submission.submittedAt)}</td><td>${e(attachmentDisposalLabel(submission) || `${submission.files.length}개`)}</td><td>${statusBadge(submission.status)}</td><td><button type="button" class="button secondary" data-review="${e(submission.id)}">${submission.status === 'pending' ? '검토하기' : '내역 보기'}</button></td></tr>`;
  }).join('');
  $('#reviewEmpty').hidden = rows.length > 0;
}

function disposalRowsInView() {
  const courseId = $('#certificateDisposalCourse').value;
  return certificateDisposal.rows.filter(row => !courseId || row.courseId === courseId);
}

function openCertificateDisposal() {
  const courses = new Map(periodCourses().map(course => [course.id,course]));
  const members = new Map(data.members.map(member => [member.id,member]));
  const latest = new Set(latestSubmissions().map(submission => submission.id));
  const rows = [];
  for (const submission of data.submissions) {
    const course = courses.get(submission.courseId), member = members.get(submission.memberId);
    if (!course || !submission.files?.length || !includesQuery(member?.name,member?.team,course.name,course.requestDepartment)) continue;
    rows.push({id:submission.id, version:submission.version, courseId:course.id, courseName:course.name,
      memberName:member?.name || '이름 미상', memberTeam:member?.team || '', submittedAt:submission.submittedAt,
      previous:!latest.has(submission.id), status:submission.status, fileCount:submission.files.length});
  }
  rows.sort((left,right) => right.submittedAt.localeCompare(left.submittedAt) || left.memberName.localeCompare(right.memberName,'ko'));
  certificateDisposal = {rows, selected:new Set(), confirming:false, busy:false};
  const usedCourses = new Set(rows.map(row => row.courseId));
  $('#certificateDisposalCourse').innerHTML = '<option value="">조회 범위 전체 교육</option>' +
    [...courses.values()].filter(course => usedCourses.has(course.id)).map(course => `<option value="${e(course.id)}">${e(course.name)}</option>`).join('');
  setError($('#certificateDisposalError'), '');
  renderCertificateDisposal();
  openDialog($('#certificateDisposalDialog'));
}

function renderCertificateDisposal() {
  const {rows, selected, confirming, busy:processing} = certificateDisposal;
  const chosen = rows.filter(row => selected.has(row.id));
  const visible = confirming ? chosen : disposalRowsInView();
  const selectedInView = visible.filter(row => selected.has(row.id)).length;
  const fileCount = chosen.reduce((total,row) => total + row.fileCount,0);
  $('#certificateDisposalScope').textContent = confirming
    ? '아래 제출본에 첨부된 PDF와 사진 전체가 파기됩니다.'
    : `${periodOptions().year}년 현재 조회 범위의 제출본입니다. 검토 상태와 관계없이 이전 제출본도 선택할 수 있습니다.`;
  $('#certificateDisposalCount').textContent = `제출본 ${chosen.length}건 선택 · 첨부파일 ${fileCount}개`;
  $('#certificateDisposalFilters').hidden = confirming;
  $('#certificateDisposalSelectionHead').hidden = confirming;
  const selectAll = $('#selectAllCertificateDisposal');
  selectAll.disabled = !visible.length || processing;
  selectAll.checked = visible.length > 0 && selectedInView === visible.length;
  selectAll.indeterminate = selectedInView > 0 && selectedInView < visible.length;
  $('#certificateDisposalRows').innerHTML = visible.map(row => `<tr>
    ${confirming ? '' : `<td><input type="checkbox" value="${e(row.id)}" aria-label="${e(`${row.memberName} ${row.courseName} ${formatTime(row.submittedAt)} 제출본 선택`)}" ${selected.has(row.id) ? 'checked' : ''}></td>`}
    <td><strong>${e(row.memberName)}</strong><span class="subline">${e(row.memberTeam)}</span></td><td>${e(row.courseName)}</td>
    <td>${e(formatTime(row.submittedAt))}<span class="subline">${row.previous ? '이전 제출본' : '최신 제출본'} · ${e(statusLabel(row.status))}</span></td><td>${row.fileCount}개</td>
  </tr>`).join('');
  $('#certificateDisposalEmpty').hidden = visible.length > 0;
  $('#certificateDisposalWarning').hidden = !confirming;
  const back = $('#backCertificateDisposalButton'), submit = $('#submitCertificateDisposalButton');
  back.hidden = !confirming;
  back.disabled = processing;
  $('#cancelCertificateDisposalButton').disabled = processing;
  $('#closeCertificateDisposalButton').disabled = processing;
  submit.disabled = processing || !chosen.length;
  submit.textContent = processing ? '파기 처리 중…' : confirming ? `${fileCount}개 첨부파일 파기` : '파기 대상 확인';
}

async function submitCertificateDisposal(event) {
  event.preventDefault();
  const state = certificateDisposal;
  if (!state || state.busy || !state.selected.size) return;
  setError($('#certificateDisposalError'), '');
  if (!state.confirming) {
    state.confirming = true;
    renderCertificateDisposal();
    $('#backCertificateDisposalButton').focus();
    return;
  }
  state.busy = true;
  renderCertificateDisposal();
  try {
    const submissions = state.rows.filter(row => state.selected.has(row.id)).map(({id,version}) => ({id,version}));
    const result = await api('/admin/certificate-disposal',{method:'POST',body:{confirm:true,submissions}});
    closeDialog($('#certificateDisposalDialog'));
    showToast(result.pending ? `첨부파일 ${result.deleted}개 파기 완료. ${result.pending}개는 예약 작업에서 처리합니다.` : `첨부파일 ${result.deleted}개를 파기했습니다.`);
    await loadData().catch(() => {});
  } catch (error) {
    if (error.code === 'VERSION_CONFLICT') {
      await loadData().then(openCertificateDisposal).catch(() => {});
    }
    setError($('#certificateDisposalError'),error.message);
  } finally {
    if (certificateDisposal === state && $('#certificateDisposalDialog').open) {
      state.busy = false;
      renderCertificateDisposal();
    }
  }
}

function renderCourses() {
  const visibility = $('#courseVisibilityFilter').value;
  const rows = periodCourses().filter(course => {
    if (visibility === 'active' && course.archived) return false;
    if (visibility === 'published' && (!course.published || course.archived)) return false;
    if (visibility === 'draft' && (course.published || course.archived)) return false;
    if (visibility === 'archived' && !course.archived) return false;
    return includesQuery(course.name, course.site, course.requestDepartment);
  });
  $('#courseTableBody').innerHTML = rows.map(course => {
    const targets = data.members.filter(member => member.active && !['exempt', 'not_target'].includes(getStatus(course, member, data.submissions, data.overrides)));
    const approved = targets.filter(member => getStatus(course, member, data.submissions, data.overrides) === 'approved').length;
    const zip = course.certificateUploadsClosed ? '<span class="muted">파일 보관 종료</span>' : `<button type="button" class="button ghost" data-course-download="${e(course.id)}">ZIP</button>`;
    return `<tr><td class="course-title"><strong>${e(course.name)} ${isNewCourse(course) ? '<span class="badge info">NEW</span>' : ''}</strong><span class="subline">${e(course.requestDepartment || '요청부서 미등록')} · ${e(course.site || '사이트명 미등록')}</span></td><td>${e(periodLabel(course))}</td><td>${formatDate(course.deadline)}<span class="subline">제출 ${formatDate(course.submissionDeadline)}</span></td><td>${visibilityBadge(course)}</td><td>${approved} / ${targets.length}명</td><td><div class="actions-cell"><button type="button" class="button secondary" data-course-edit="${e(course.id)}">수정</button><button type="button" class="button ghost" data-course-copy="${e(course.id)}">복제</button>${zip}</div></td></tr>`;
  }).join('');
  $('#courseEmpty').hidden = rows.length > 0;
}
function renderMembers() {
  const active = $('#memberActiveFilter').value;
  const rows = data.members.filter(member => (active === 'all' || member.active === (active === 'active')) && includesQuery(member.name, member.team, member.position));
  $('#memberTableBody').innerHTML = rows.map(member => `<tr><td><strong>${e(member.name)}</strong></td><td>${e(member.team || '—')}</td><td>${e(member.position || '—')}</td><td>${formatDate(member.joinedOn)}<span class="subline">전출 ${formatDate(member.leftOn)}</span></td><td><span class="badge ${member.active ? 'success' : 'muted'}">${member.active ? '재직' : '전출·비활성'}</span></td><td><div class="actions-cell"><button type="button" class="button secondary" data-member-edit="${e(member.id)}">수정</button><button type="button" class="button ghost" data-member-exemptions="${e(member.id)}" aria-label="${e(member.name)} 교육 면제 일괄 설정">교육 면제 설정</button></div></td></tr>`).join('');
  $('#memberEmpty').hidden = rows.length > 0;
  $('#editMemberOrderButton').disabled = data.members.filter(member => member.active).length < 2;
}

function resetMemberOrderDraft() {
  memberOrderDraft = data.members.filter(member => member.active).map(member => member.id);
  memberOrderVersion = data.memberOrder?.version || 0;
}
function renderMemberOrder() {
  const members = new Map(data.members.map(member => [member.id, member]));
  $('#memberOrderCount').textContent = `재직 부서원 ${memberOrderDraft.length}명`;
  memberOrderRendering = true;
  try { $('#memberOrderList').innerHTML = memberOrderDraft.map((id, index) => {
    const member = members.get(id);
    return `<li class="member-order-row" data-order-member="${e(id)}" draggable="${!memberOrderBusy}" tabindex="-1"><label class="member-order-number"><span>순서</span><input type="number" inputmode="numeric" min="1" max="${memberOrderDraft.length}" step="1" required value="${index + 1}" data-order-position="${e(id)}" aria-label="${e(member.name)} 순서 번호" ${memberOrderBusy ? 'disabled' : ''}></label><div class="member-order-name"><strong>${e(member.name)}</strong><small>${e([member.team, member.position].filter(Boolean).join(' · '))}</small></div></li>`;
  }).join(''); } finally { memberOrderRendering = false; }
  $('#saveMemberOrderButton').disabled = memberOrderBusy || memberOrderDraft.length < 2;
  $('#reloadMemberOrderButton').disabled = memberOrderBusy;
  for (const button of $$('[data-close="memberOrderDialog"]')) button.disabled = memberOrderBusy;
}
function openMemberOrder() {
  if (loading) { showToast('최신 명단을 불러오는 중입니다. 잠시 후 다시 선택해 주세요.', 'info'); return; }
  resetMemberOrderDraft(); memberOrderDraggingId = null;
  setError($('#memberOrderError'), ''); $('#memberOrderAnnouncement').textContent = '';
  renderMemberOrder(); openDialog($('#memberOrderDialog'));
}
function moveMemberOrder(id, destination, focusId) {
  if (memberOrderBusy) return;
  const source = memberOrderDraft.indexOf(id);
  if (source < 0 || destination < 0 || destination >= memberOrderDraft.length || source === destination) return;
  memberOrderDraft.splice(source, 1); memberOrderDraft.splice(destination, 0, id);
  renderMemberOrder();
  const member = data.members.find(item => item.id === id);
  $('#memberOrderAnnouncement').textContent = `${member.name} 님을 ${destination + 1}번째로 옮겼습니다.`;
  if (focusId === null) return;
  const row = $$('#memberOrderList [data-order-member]').find(item => item.dataset.orderMember === (focusId || id));
  const input = focusId ? $('[data-order-position]', row) : null;
  (input || row)?.focus();
  input?.select();
}
function applyMemberOrderPositions(focusId = null, report = false) {
  if (memberOrderBusy || memberOrderRendering) return false;
  const inputs = $$('#memberOrderList [data-order-position]');
  const invalid = inputs.find(input => !input.validity.valid || !Number.isInteger(input.valueAsNumber));
  if (invalid) {
    setError($('#memberOrderError'), `순서 번호는 1부터 ${memberOrderDraft.length} 사이의 정수로 입력해 주세요.`);
    if (report) { invalid.focus(); invalid.reportValidity(); }
    return false;
  }
  setError($('#memberOrderError'), '');
  // Read pending values before moving rows, since each move replaces the inputs.
  const changes = inputs.map(input => ({id:input.dataset.orderPosition, destination:input.valueAsNumber - 1}))
    .filter(change => memberOrderDraft.indexOf(change.id) !== change.destination);
  for (const change of changes) moveMemberOrder(change.id, change.destination, null);
  // Let the browser finish focusing the clicked (now replaced) input first.
  if (changes.length && focusId) setTimeout(() => {
    if (!$('#memberOrderDialog').open || memberOrderBusy) return;
    const input = $$('#memberOrderList [data-order-position]').find(item => item.dataset.orderPosition === focusId);
    input?.focus(); input?.select();
  }, 0);
  return true;
}
async function reloadMemberOrder() {
  if (memberOrderBusy || loading) return;
  memberOrderBusy = true; renderMemberOrder(); setError($('#memberOrderError'), '');
  try {
    await loadData(); resetMemberOrderDraft();
    $('#memberOrderAnnouncement').textContent = '저장된 최신 순서와 명단을 불러왔습니다.';
  } catch (error) { setError($('#memberOrderError'), error.message); }
  finally { memberOrderBusy = false; renderMemberOrder(); }
}
async function saveMemberOrder(event) {
  event.preventDefault(); if (memberOrderBusy) return;
  if (!applyMemberOrderPositions(null, true)) return;
  memberOrderBusy = true; renderMemberOrder(); setError($('#memberOrderError'), '');
  busy($('#saveMemberOrderButton'), true, '순서를 저장하고 있습니다…');
  try {
    await api('/admin/member-order', {method:'PUT', body:{memberIds:[...memberOrderDraft],version:memberOrderVersion}});
    closeDialog($('#memberOrderDialog')); showToast('이름 표시 순서를 저장했습니다. 교육 안내 페이지를 새로고침하면 반영됩니다.');
    try { await loadData(); } catch { showToast('순서는 저장됐습니다. 최신 명단을 보려면 새로고침해 주세요.', 'info'); }
  } catch (error) {
    setError($('#memberOrderError'), error.status === 409 ? `${error.message} ‘최신 순서 불러오기’를 누른 뒤 다시 편집해 주세요.` : error.message);
  } finally { memberOrderBusy = false; busy($('#saveMemberOrderButton'), false); renderMemberOrder(); }
}
function resetDepartmentChartDraft() {
  const chart = data.departmentChart;
  departmentChartDraft = {
    leaderId:chart?.leaderId || '',
    teams:Array.from({length:4}, (_, index) => {
      const team = chart?.teams?.[index];
      return {id:`team-${index + 1}`,name:team?.name || `${index + 1}팀`,memberIds:[...(team?.memberIds || [])]};
    }),
  };
  departmentChartVersion = chart?.version || 0;
  departmentActiveIds = data.members.filter(member => member.active).map(member => member.id);
}
function renderDepartmentPreview() {
  if (!departmentChartDraft) return;
  const preview = departmentMarkup(data.members, departmentChartDraft, {selectable:false});
  $('#departmentChartPreview').innerHTML = preview.html;
  $('#departmentAssignmentCount').textContent = `재직 ${departmentActiveIds.length}명 · 팀 배치 대기 ${preview.unassignedCount}명`;
}
function renderDepartmentAssignments() {
  $('#departmentAssignmentBody').innerHTML = data.members.filter(member => member.active).map(member => {
    const isLeader = departmentChartDraft.leaderId === member.id;
    const assigned = departmentChartDraft.teams.find(team => team.memberIds.includes(member.id))?.id || '';
    const options = isLeader ? '<option value="leader">과장</option>' : `<option value="">팀 배치 대기</option>${departmentChartDraft.teams.map((team, index) => `<option value="${e(team.id)}" data-department-option="${e(team.id)}" ${assigned === team.id ? 'selected' : ''}>${e(team.name || `${index + 1}팀`)}</option>`).join('')}`;
    return `<tr><td><strong>${e(member.name)}</strong><small>${e([member.team,member.position].filter(Boolean).join(' · ') || '팀·직급 미등록')}</small></td><td><select data-department-member="${e(member.id)}" aria-label="${e(member.name)} 조직도 배치" ${isLeader || departmentChartBusy ? 'disabled' : ''}>${options}</select></td></tr>`;
  }).join('');
}
function renderDepartmentChartEditor() {
  if (!departmentChartDraft) return;
  $('#departmentLeader').innerHTML = `<option value="">과장 미지정</option>${data.members.filter(member => member.active).map(member => `<option value="${e(member.id)}">${e(member.name)}${member.team || member.position ? ` · ${e([member.team,member.position].filter(Boolean).join(' · '))}` : ''}</option>`).join('')}`;
  $('#departmentLeader').value = departmentChartDraft.leaderId;
  $('#departmentTeamFields').innerHTML = departmentChartDraft.teams.map((team,index) => `<div class="field"><label for="departmentTeam${index + 1}">${index + 1}번째 팀 이름</label><input id="departmentTeam${index + 1}" data-department-team="${e(team.id)}" value="${e(team.name)}" required maxlength="100"></div>`).join('');
  renderDepartmentAssignments(); renderDepartmentPreview();
  for (const control of $$('input,select,button', $('#departmentChartDialog'))) {
    control.disabled = departmentChartBusy || control.dataset.departmentMember === departmentChartDraft.leaderId;
  }
}
function openDepartmentChart() {
  if (loading) { showToast('최신 명단을 불러오는 중입니다. 잠시 후 다시 선택해 주세요.', 'info'); return; }
  resetDepartmentChartDraft(); setError($('#departmentChartError'), '');
  renderDepartmentChartEditor(); openDialog($('#departmentChartDialog'));
}
async function reloadDepartmentChart() {
  if (departmentChartBusy || loading) return;
  departmentChartBusy = true; renderDepartmentChartEditor(); setError($('#departmentChartError'), '');
  try { await loadData(); resetDepartmentChartDraft(); }
  catch (error) { setError($('#departmentChartError'), error.message); }
  finally { departmentChartBusy = false; renderDepartmentChartEditor(); }
}
async function saveDepartmentChart(event) {
  event.preventDefault(); if (departmentChartBusy) return;
  if (!$('#departmentChartForm').reportValidity()) return;
  const teams = departmentChartDraft.teams.map(team => ({...team,name:team.name.trim(),memberIds:[...team.memberIds]}));
  if (teams.some(team => !team.name) || new Set(teams.map(team => team.name)).size !== 4) {
    setError($('#departmentChartError'), '4개 팀의 이름을 서로 다르게 입력해 주세요.'); return;
  }
  departmentChartBusy = true; renderDepartmentChartEditor(); setError($('#departmentChartError'), '');
  busy($('#saveDepartmentChartButton'), true, '조직도를 저장하고 있습니다…');
  try {
    await api('/admin/department-chart', {method:'PUT',body:{leaderId:departmentChartDraft.leaderId,teams,activeMemberIds:[...departmentActiveIds],version:departmentChartVersion}});
    closeDialog($('#departmentChartDialog')); showToast('조직도를 저장했습니다. 교육 안내 페이지를 새로고침하면 반영됩니다.');
    try { await loadData(); } catch { showToast('조직도는 저장됐습니다. 최신 명단을 보려면 새로고침해 주세요.', 'info'); }
  } catch (error) {
    setError($('#departmentChartError'), error.status === 409 ? `${error.message} ‘최신 조직도 불러오기’를 누른 뒤 다시 편집해 주세요.` : error.message);
  } finally { departmentChartBusy = false; busy($('#saveDepartmentChartButton'), false); renderDepartmentChartEditor(); }
}
function statusRows() {
  return {courses: publishedCourses(), members: data.members.filter(member => member.active && includesQuery(member.name, member.team, member.position))};
}
function renderStatus() {
  const {courses, members} = statusRows();
  $('#statusTableHead').innerHTML = `<tr><th>부서원</th>${courses.map(course => `<th class="course-head">${e(course.name)}</th>`).join('')}<th>이수율</th></tr>`;
  $('#statusTableBody').innerHTML = members.map(member => {
    const progress = getProgress(courses, member, data.submissions, data.overrides);
    return `<tr><td><strong>${e(member.name)}</strong><span class="subline">${e(member.team || member.position || '')}</span></td>${courses.map(course => {
      const status = getStatus(course, member, data.submissions, data.overrides);
      return `<td><button type="button" class="cell-button" data-record-member="${e(member.id)}" data-record-course="${e(course.id)}" aria-label="${e(`${member.name} ${course.name} ${statusLabel(status)} 기록 보기`)}">${statusBadge(status)}</button></td>`;
    }).join('')}<td class="status-summary"><strong>${progress.percent}%</strong><span class="subline">${progress.approved} / ${progress.total}개</span><div class="mini-progress"><span style="width:${Math.min(100, Math.max(0, progress.percent))}%"></span></div></td></tr>`;
  }).join('');
  $('#statusEmpty').hidden = courses.length > 0 && members.length > 0;
  $('#exportExcelButton').disabled = !courses.length || !members.length;
}
const auditActions = {
  certificate_access_requested:'파일 접근 요청 접수', certificates_downloaded:'ZIP 요청 집계',
  certificate_disposed:'첨부파일 자동 파기',
  certificate_manual_disposal_requested:'첨부파일 일괄 파기 요청', certificate_manually_disposed:'첨부파일 수동 파기 완료',
  certificate_submitted:'수료증 제출', certificate_imported:'수료증 일괄 등록', submission_reviewed:'수료증 검토',
  course_created:'교육 등록', course_updated:'교육 수정', member_created:'부서원 등록', member_updated:'부서원 수정',
  member_order_updated:'이름 순서 변경', department_chart_updated:'조직도 변경',
  completion_override:'이수 상태 수동 처리', course_exemptions_updated:'교육 면제 일괄 설정', legacy_imported:'기존 기록 병합',
};

function auditActor(entry) {
  const detail = entry.detail || {};
  if (entry.actor === 'system') return {label:'시스템',assurance:'자동 파기'};
  const role = detail.actorRole || (entry.actor === 'admin' ? 'admin' : 'member');
  if (role === 'admin') return {label:'관리자 공용',assurance:detail.identityAssurance === 'shared_admin_password' ? '공용 비밀번호 · 개인 식별 불가' : '관리자 작업 · 개인 식별 불가'};
  const selected = data.members.find(member => member.id === entry.actor);
  return {label:selected ? `${selected.name} 이름 선택` : '이름 선택 사용자',assurance:'본인 미확인'};
}

function renderAudit() {
  const filter = $('#auditTypeFilter').value;
  const filesOnly = filter === 'files';
  const disposalOnly = filter === 'disposal';
  const source = filesOnly ? fileAccess.entries : disposalOnly
    ? data.audit.filter(entry => ['certificate_disposed','certificate_manual_disposal_requested','certificate_manually_disposed'].includes(entry.action)) : data.audit;
  const rows = source.filter(entry => {
    const detail = entry.detail || {};
    const owner = data.members.find(member => member.id === detail.memberId);
    const exemptions = entry.action === 'course_exemptions_updated' ? detail.changes || [] : [];
    return includesQuery(auditActions[entry.action],courseName(detail.courseId),owner?.name,auditActor(entry).label,detail.fileId,detail.requestId,...exemptions.map(change => courseName(change.courseId)));
  }).sort((left,right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')) || String(right.id).localeCompare(String(left.id)));
  $('#fileAccessFilterForm').hidden = !filesOnly;
  $('#fileAccessQueryButton').disabled = fileAccess.loading;
  setError($('#fileAccessError'),filesOnly ? fileAccess.error : '');
  $('#auditScope').textContent = filesOnly
    ? fileAccess.loading ? '파일 요청 기록을 불러오고 있습니다…' : `파일 요청 ${fileAccess.entries.length}건 불러옴 · 현재 검색 결과 ${rows.length}건. ‘더 보기’로 이전 기록을 계속 조회할 수 있습니다.`
    : disposalOnly ? `최근 감사 기록에서 파기 요청·결과 ${rows.length}건을 표시합니다.`
      : `전체 감사 기록 중 최근 최대 500건에서 ${rows.length}건을 표시합니다. 이전 파일 요청은 ‘파일 열람·다운로드 요청’에서 조회하세요.`;
  $('#auditTableBody').innerHTML = rows.map(entry => {
    const detail = entry.detail || {};
    const owner = data.members.find(member => member.id === detail.memberId);
    const actor = auditActor(entry);
    const isFile = entry.action === 'certificate_access_requested';
    const mode = {preview:'미리보기',download:'개별 내려받기',zip:'ZIP 포함 파일'}[detail.accessMode];
    const operation = auditActions[entry.action] || '기타 관리 작업';
    if (entry.action === 'certificate_manual_disposal_requested') {
      return `<tr><td>${e(formatTime(entry.createdAt))}</td><td><strong>${e(operation)}</strong></td><td>제출본 ${e(detail.submissionCount)}건 · 첨부파일 ${e(detail.fileCount)}개</td><td><strong>${e(actor.label)}</strong><span class="subline">${e(actor.assurance)}</span></td><td class="audit-identifiers"><strong>요청 ID</strong><span>${e(detail.requestId)}</span></td></tr>`;
    }
    if (entry.action === 'course_exemptions_updated') {
      const changes = detail.changes || [];
      return `<tr><td>${e(formatTime(entry.createdAt))}</td><td><strong>${e(operation)}</strong><span class="subline">${changes.length}개 교육</span></td><td><strong>${e(owner?.name || '부서원 미상')}</strong>${changes.map(change => `<span class="subline">${e(courseName(change.courseId))} · ${change.exempt ? '면제 추가' : '면제 해제'}</span>`).join('')}</td><td><strong>${e(actor.label)}</strong><span class="subline">${e(actor.assurance)}</span></td><td>—</td></tr>`;
    }
    const target = detail.courseId ? courseName(detail.courseId) : '해당 교육 없음';
    return `<tr><td>${e(formatTime(detail.requestAcceptedAt || entry.createdAt))}<span class="subline">${isFile || entry.action === 'certificates_downloaded' ? '요청 접수 시각' : '작업 기록 시각'}</span></td><td><strong>${e(operation)}</strong>${isFile ? `<span class="subline">${e(mode || '방식 미기록')} · 완료 여부 미확인</span>` : entry.action === 'certificates_downloaded' ? `<span class="subline">${Number.isSafeInteger(detail.fileCount) ? detail.fileCount : '—'}개 파일 · 완료 여부 미확인</span>` : ''}</td><td><strong>${e(target)}</strong><span class="subline">${owner ? `파일 소유자: ${e(owner.name)}` : '파일 소유자 해당 없음'}</span></td><td><strong>${e(actor.label)}</strong><span class="subline">${e(actor.assurance)}</span></td><td class="audit-identifiers">${detail.fileId ? `<strong>파일 ID</strong><span>${e(detail.fileId)}</span>` : '<span class="muted">개별 파일 ID 없음</span>'}${detail.requestId ? `<span class="subline">요청 ID: ${e(detail.requestId)}</span>` : ''}</td></tr>`;
  }).join('');
  $('#auditEmpty').hidden = rows.length > 0 || (filesOnly && (fileAccess.loading || Boolean(fileAccess.error)));
  $('#auditEmpty').textContent = filesOnly ? '조회 조건에 해당하는 파일 요청 기록이 없습니다. 기록 기능 도입 전의 개별 열람은 남아 있지 않습니다.' : '조회 조건에 해당하는 감사 기록이 없습니다.';
  $('#fileAccessMoreButton').hidden = !filesOnly || !fileAccess.nextCursor;
  $('#fileAccessMoreButton').disabled = fileAccess.loading;
  $('#fileAccessMoreButton').textContent = fileAccess.loading ? '기록을 불러오는 중…' : '이전 파일 요청 더 보기';
}

function resetFileAccess() { fileAccess = {entries:[],nextCursor:null,fileId:'',loaded:false,loading:false,error:''}; }

async function loadFileAccess({more = false} = {}) {
  if (more && (fileAccess.loading || !fileAccess.nextCursor)) return;
  if (!more) { resetFileAccess(); fileAccess.fileId = $('#fileAccessId').value.trim(); }
  const state = fileAccess;
  state.loading = true; state.error = ''; renderAudit();
  const query = new URLSearchParams({limit:'50'});
  if (state.fileId) query.set('fileId',state.fileId);
  if (more) query.set('cursor',state.nextCursor);
  try {
    const response = await api(`/admin/file-access?${query}`);
    if (!Array.isArray(response.entries) || !(response.nextCursor == null || typeof response.nextCursor === 'string')) throw new Error('파일 요청 기록 응답을 확인할 수 없습니다.');
    if (fileAccess !== state) return;
    const ids = new Set(state.entries.map(entry => entry.id));
    state.entries.push(...response.entries.filter(entry => !ids.has(entry.id)));
    state.nextCursor = response.nextCursor; state.loaded = true;
  } catch (error) {
    if (fileAccess !== state) return;
    state.error = `파일 요청 기록을 불러오지 못했습니다. ${error.message}`;
    if (error.status === 401) showLogin();
  } finally { if (fileAccess === state) { state.loading = false; renderAudit(); } }
}

function render() { renderStats(); renderReview(); renderCourses(); renderMembers(); renderStatus(); renderAudit(); }
function switchTab(tab, focus = false) {
  currentTab = tab;
  $('#overviewTop').classList.toggle('managing',tab!=='overview');
  if(tab==='overview')renderStats();
  $$('[data-tab]').forEach(button => {
    const selected = button.dataset.tab === tab;
    button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
    if (selected && focus) button.focus();
  });
  ['overview', 'review', 'courses', 'members', 'status', 'audit'].forEach(name => { $(`#view-${name}`).hidden = name !== tab; });
  if (tab === 'audit' && $('#auditTypeFilter').value === 'files' && !fileAccess.loaded && !fileAccess.loading) void loadFileAccess();
}

function checkboxes(name, selected = []) {
  const chosen = new Set(selected);
  return data.members.map(member => `<label class="check-label"><input type="checkbox" name="${name}" value="${e(member.id)}" ${chosen.has(member.id) ? 'checked' : ''}><span>${e(member.name)} <small>${e(member.team || member.position || '')}${member.active ? '' : ' · 전출'}</small></span></label>`).join('');
}
function updateCoursePeriod(value) {
  const type = $('#coursePeriodType').value;
  $('#coursePeriodValueField').hidden = type === 'year';
  const count = type === 'quarter' ? 4 : 12;
  $('#coursePeriodValue').innerHTML = Array.from({length: count}, (_, i) => `<option value="${i + 1}">${i + 1}${type === 'quarter' ? '분기' : '월'}</option>`).join('');
  $('#coursePeriodValue').value = String(value || (type === 'quarter' ? Math.ceil((new Date().getMonth() + 1) / 3) : new Date().getMonth() + 1));
}
function openCourse(id = null, copy = false) {
  const source = data.courses.find(course => course.id === id);
  editingCourse = copy ? null : source || null;
  const course = source ? {...source} : {
    name: '', site: '', url: '', requestDepartment: '', year: Number($('#yearFilter').value), periodType: 'year', periodValue: 0,
    deadline: '', submissionDeadline: '', details: [], requirement: 'all', requirementNote: '', description: '',
    targetMode: 'all', targetMemberIds: [], exemptMemberIds: [], published: false, archived: false,
  };
  if (copy) { course.name = `${course.name} (복사)`; course.published = false; course.archived = false; }
  $('#courseForm').reset();
  $('#courseDialogTitle').textContent = copy ? '교육 복제' : editingCourse ? '교육 수정' : '새 교육 등록';
  for (const name of ['name', 'site', 'url', 'requestDepartment', 'year', 'periodType', 'deadline', 'submissionDeadline', 'requirement', 'requirementNote', 'description', 'targetMode']) $('#courseForm').elements.namedItem(name).value = course[name] ?? '';
  $('#courseDetails').value = (course.details || []).join('\n');
  if (course.importMissingName) $('#courseName').value = '';
  if (course.importMissingYear) $('#courseYear').value = '';
  $('#coursePublished').checked = Boolean(course.published); $('#courseArchived').checked = Boolean(course.archived);
  $('#targetMemberChecks').innerHTML = checkboxes('targetMemberIds', course.targetMemberIds);
  $('#exemptMemberChecks').innerHTML = checkboxes('exemptMemberIds', course.exemptMemberIds);
  $('#targetMembersField').hidden = course.targetMode !== 'selected';
  updateCoursePeriod(course.periodValue); setError($('#courseError'), ''); openDialog($('#courseDialog'));
}
async function saveCourse(event) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const course = {
    name: fields.get('name').trim(), site: fields.get('site').trim(), url: fields.get('url').trim(), requestDepartment: fields.get('requestDepartment').trim(),
    year: Number(fields.get('year')), periodType: fields.get('periodType'), periodValue: fields.get('periodType') === 'year' ? 0 : Number(fields.get('periodValue')),
    deadline: fields.get('deadline'), submissionDeadline: fields.get('submissionDeadline'),
    details: fields.get('details').split(/\r?\n/).map(value => value.trim()).filter(Boolean),
    requirement: fields.get('requirement'), requirementNote: fields.get('requirementNote').trim(), description: fields.get('description').trim(),
    published: fields.has('published'), archived: fields.has('archived'), targetMode: fields.get('targetMode'),
    targetMemberIds: fields.getAll('targetMemberIds'), exemptMemberIds: fields.getAll('exemptMemberIds'),
  };
  setError($('#courseError'), '');
  if (course.targetMode === 'selected' && !course.targetMemberIds.length) { setError($('#courseError'), '교육 대상 부서원을 한 명 이상 선택해 주세요.'); return; }
  if (course.requirement === 'custom' && !course.requirementNote) { setError($('#courseError'), '별도 이수 조건을 입력해 주세요.'); return; }
  if (!/^https?:\/\//i.test(course.url)) { setError($('#courseError'), '수강 링크는 http:// 또는 https://로 시작해야 합니다.'); return; }
  busy($('#saveCourseButton'), true, '교육을 저장하고 있습니다…');
  try {
    await api(editingCourse ? `/admin/courses/${encodeURIComponent(editingCourse.id)}` : '/admin/courses', {method: editingCourse ? 'PUT' : 'POST', body: {...course, ...(editingCourse ? {version: editingCourse.version} : {})}});
    closeDialog($('#courseDialog')); await loadData();
    showToast(course.archived ? '교육을 보관했습니다.' : course.published ? '교육을 저장하고 공개했습니다.' : '교육을 임시저장했습니다.');
  } catch (error) { setError($('#courseError'), error.message); }
  finally { busy($('#saveCourseButton'), false); }
}
function openMember(id = null) {
  editingMember = data.members.find(member => member.id === id) || null;
  const member = editingMember || {name: '', team: '', position: '', active: true, joinedOn: '', leftOn: '', note: ''};
  $('#memberForm').reset(); $('#memberDialogTitle').textContent = editingMember ? '부서원 정보 수정' : '새 부서원 등록';
  for (const name of ['name', 'team', 'position', 'joinedOn', 'leftOn', 'note']) $('#memberForm').elements.namedItem(name).value = member[name] || '';
  $('#memberActive').value = String(member.active); setError($('#memberError'), ''); openDialog($('#memberDialog'));
  $('#memberHistoryField').hidden = !editingMember;
  if (editingMember) void loadMemberHistory(member);
}
function memberHistoryMarkup(member, history) {
  const fields = [
    ['name', '이름'], ['team', '팀'], ['position', '직급'],
    ['active', '재직 상태'], ['joinedOn', '전입일'], ['leftOn', '전출일'],
  ];
  const valueLabel = (key, value) => key === 'active'
    ? value === true ? '재직' : value === false ? '전출·비활성' : '미등록'
    : ['joinedOn', 'leftOn'].includes(key) ? formatDate(value) : value || '미등록';
  const entries = history.filter(entry => entry.action === 'member_updated').map(entry => {
    const {before = {}, after = {}} = entry.detail || {};
    const changes = fields.filter(([key]) => before[key] !== after[key]).map(([key, label]) =>
      `${e(label)}: ${e(valueLabel(key, before[key]))} → ${e(valueLabel(key, after[key]))}`);
    return changes.length ? `<li><strong>${e(formatTime(entry.createdAt))}</strong><p>${changes.join('<br>')}</p></li>` : '';
  }).filter(Boolean);
  return `<p class="form-help">등록 시각: ${e(formatTime(member.createdAt))}</p>${entries.length
    ? `<ul class="history-list">${entries.join('')}</ul>`
    : '<p class="muted">등록 후 인사 정보 변경 이력이 없습니다.</p>'}`;
}
async function loadMemberHistory(member) {
  const container = $('#memberHistoryContent');
  container.innerHTML = '<p class="muted" role="status">인사 변경 이력을 불러오고 있습니다.</p>';
  try {
    const result = await api(`/admin/members/${encodeURIComponent(member.id)}/history`);
    if (!Array.isArray(result.history)) throw new Error('인사 변경 이력 응답을 확인할 수 없습니다.');
    if (editingMember?.id !== member.id || !$('#memberDialog').open) return;
    container.innerHTML = memberHistoryMarkup(member, result.history);
  } catch (error) {
    if (editingMember?.id !== member.id || !$('#memberDialog').open) return;
    container.innerHTML = `<p class="field-error" role="alert">인사 변경 이력을 불러오지 못했습니다. ${e(error.message)}</p>`;
  }
}
async function saveMember(event) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const member = Object.fromEntries(['name', 'team', 'position', 'joinedOn', 'leftOn', 'note'].map(name => [name, fields.get(name).trim()]));
  member.active = fields.get('active') === 'true'; setError($('#memberError'), '');
  if (member.joinedOn && member.leftOn && member.leftOn < member.joinedOn) { setError($('#memberError'), '전출일은 전입일 이후로 입력해 주세요.'); return; }
  if (editingMember && member.name !== editingMember.name && !confirm('이름을 변경합니다. 같은 부서원의 개명·오타 수정이 맞습니까?\n전입자는 새 부서원으로 등록해야 합니다.')) return;
  busy($('#saveMemberButton'), true, '부서원을 저장하고 있습니다…');
  try {
    await api(editingMember ? `/admin/members/${encodeURIComponent(editingMember.id)}` : '/admin/members', {method: editingMember ? 'PUT' : 'POST', body: {...member, ...(editingMember ? {version: editingMember.version} : {})}});
    closeDialog($('#memberDialog')); await loadData(); showToast(editingMember ? '부서원 정보를 수정했습니다.' : '새 부서원을 등록했습니다.');
  } catch (error) { setError($('#memberError'), error.message); }
  finally { busy($('#saveMemberButton'), false); }
}

function memberExemptionSnapshot(memberId, draft = new Map()) {
  const member = data.members.find(value => value.id === memberId);
  if (!member) return null;
  const submissions = data.submissions.filter(value => value.memberId === memberId);
  const overrides = new Map(data.overrides.filter(value => value.memberId === memberId).map(value => [value.courseId, value]));
  const legacy = new Set((member.legacyCompletions || []).map(String));
  const entries = new Map(data.courses.map(course => [course.id, {
    course, exempt:(course.exemptMemberIds || []).map(String).includes(memberId),
    submission:getLatestSubmission(submissions, memberId, course.id), override:overrides.get(course.id), legacy:legacy.has(course.id),
  }]));
  const changes = new Map([...draft].filter(([id, exempt]) => entries.has(id) && entries.get(id).exempt !== exempt));
  return {member, entries, changes, busy:false, stale:false};
}

function renderMemberExemptionFooter() {
  const {entries, changes, busy:working, stale} = memberExemptions;
  const added = [...changes.values()].filter(Boolean).length;
  $('#memberExemptionCount').textContent = `면제 추가 ${added}건 · 면제 해제 ${changes.size - added}건`;
  const records = [...changes.keys()].filter(id => {
    const {submission, legacy, override} = entries.get(id);
    return submission || legacy || override?.status === 'approved';
  }).length;
  const warning = $('#memberExemptionWarning');
  warning.textContent = `변경 중 제출·이수 기록이 있는 교육 ${records}건을 확인해 주세요.`;
  warning.hidden = !records;
  $('#saveMemberExemptionsButton').disabled = working || stale || !changes.size;
  $('#saveMemberExemptionsButton').textContent = working ? '처리 중…' : '면제 설정 저장';
  $('#reloadMemberExemptionsButton').hidden = !stale;
  $('#reloadMemberExemptionsButton').disabled = working;
  for (const button of $$('[data-close="memberExemptionDialog"]')) button.disabled = working;
}

function renderMemberExemptions() {
  const {member, entries, changes, busy:working} = memberExemptions;
  const year = $('#memberExemptionYear');
  const quarter = $('#memberExemptionQuarter');
  year.disabled = quarter.disabled = working;
  const filtered = [...entries.values()].filter(({course}) => matchesPeriod(course, {year:Number(year.value),quarter:Number(quarter.value)}))
    .sort((a,b) => a.course.deadline.localeCompare(b.course.deadline) || a.course.name.localeCompare(b.course.name,'ko'));
  $('#memberExemptionMeta').textContent = [member.team, member.position, `전입일 ${formatDate(member.joinedOn)}`].filter(Boolean).join(' · ');
  $('#memberExemptionList').innerHTML = filtered.map(({course, exempt, submission, override, legacy}) => {
    const status = getStatus(course, member, submission ? [submission] : [], override ? [override] : []);
    const history = submission ? `수료증 기록 · ${statusLabel(submission.status)}` : legacy ? '기존 이수 기록' : '';
    return `<li class="member-exemption-row"><div class="member-exemption-course"><strong>${e(course.name)}</strong><span class="subline">${e(periodLabel(course))} · 제출 ${formatDate(course.submissionDeadline || course.deadline)}</span><div class="row">${statusBadge(status)}${course.archived || !course.published ? visibilityBadge(course) : ''}</div>${history ? `<span class="subline">${e(history)}</span>` : ''}${override ? '<span class="subline">현재 상태에는 담당자 수동 처리가 우선 적용됩니다.</span>' : ''}</div><label class="checkbox-line"><input type="checkbox" value="${e(course.id)}" aria-label="${e(course.name)} 면제" ${(changes.get(course.id) ?? exempt) ? 'checked' : ''} ${working ? 'disabled' : ''}> 면제</label></li>`;
  }).join('');
  $('#memberExemptionEmpty').hidden = filtered.length > 0;
  renderMemberExemptionFooter();
}

function setMemberExemptionYears(selectedYear) {
  const year = $('#memberExemptionYear');
  year.innerHTML = $('#yearFilter').innerHTML;
  year.value = selectedYear;
  if (!year.value) year.value = $('#yearFilter').value;
}

function openMemberExemptions(memberId) {
  memberExemptions = memberExemptionSnapshot(memberId);
  if (!memberExemptions) return;
  $('#memberExemptionTitle').textContent = `${memberExemptions.member.name} · 교육 면제 일괄 설정`;
  setMemberExemptionYears($('#yearFilter').value);
  const {quarter,month} = periodOptions();
  $('#memberExemptionQuarter').value = String(quarter || (month ? Math.ceil(month / 3) : ''));
  $('#memberExemptionFeedback').textContent = '';
  setError($('#memberExemptionError'), '');
  renderMemberExemptions(); openDialog($('#memberExemptionDialog'));
}

async function reloadMemberExemptions() {
  const state = memberExemptions;
  if (!state || state.busy) return;
  state.busy = true;
  setError($('#memberExemptionError'), '');
  renderMemberExemptions();
  try {
    await loadData();
    const latest = memberExemptionSnapshot(state.member.id, state.changes);
    if (!latest) throw new Error('부서원 정보를 찾을 수 없습니다. 명단을 확인해 주세요.');
    memberExemptions = latest;
    $('#memberExemptionTitle').textContent = `${latest.member.name} · 교육 면제 일괄 설정`;
    setMemberExemptionYears($('#memberExemptionYear').value);
    $('#memberExemptionFeedback').textContent = '최신 현황을 불러왔습니다. 변경할 교육을 확인해 주세요.';
  } catch(error) { setError($('#memberExemptionError'), error.message); }
  finally {
    if (memberExemptions && $('#memberExemptionDialog').open) {
      memberExemptions.busy = false;
      renderMemberExemptions();
    }
  }
}

async function saveMemberExemptions(event) {
  event.preventDefault();
  const state = memberExemptions;
  if (!state || state.busy || state.stale || !state.changes.size) return;
  const changes = [...state.changes].map(([courseId, exempt]) => {
    const {course, submission, override} = state.entries.get(courseId);
    return {courseId, exempt, version:course.version, submissionId:submission?.id || '', submissionVersion:submission?.version || 0, overrideVersion:override?.version || 0};
  });
  state.busy = true;
  $('#memberExemptionFeedback').textContent = '';
  setError($('#memberExemptionError'), '');
  renderMemberExemptions();
  try {
    const result = await api(`/admin/members/${encodeURIComponent(state.member.id)}/course-exemptions`, {
      method:'PUT',body:{memberVersion:state.member.version,changes},
    });
    closeDialog($('#memberExemptionDialog'));
    showToast(`교육 ${result.updated}건의 면제 설정을 저장했습니다.`);
    await loadData().catch(() => {});
  } catch(error) {
    state.stale = error.code === 'VERSION_CONFLICT' || !error.status;
    setError($('#memberExemptionError'), state.stale ? '최신 현황을 불러온 뒤 변경할 교육을 확인해 주세요.' : error.message);
  } finally {
    state.busy = false;
    if ($('#memberExemptionDialog').open && memberExemptions === state) renderMemberExemptions();
  }
}

function submissionHistory(memberId, courseId, selectedId = null) {
  const history = data.submissions.filter(submission => submission.memberId === memberId && submission.courseId === courseId).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  if (!history.length) return '<p class="muted">제출 이력이 없습니다.</p>';
  return `<ul class="history-list">${history.map(submission => `<li><button type="button" data-review="${e(submission.id)}">${formatTime(submission.submittedAt)} · ${e(attachmentDisposalLabel(submission) || `첨부 ${submission.files.length}개`)}${submission.id === selectedId ? ' · 현재 보는 제출' : ''}</button> ${statusBadge(submission.status)}${submission.reviewNote ? `<p>검토: ${e(submission.reviewNote)}</p>` : ''}</li>`).join('')}</ul>`;
}
function openReview(id) {
  const submission = data.submissions.find(item => item.id === id);
  if (!submission) return;
  reviewSubmissionId = id;
  const member = data.members.find(item => item.id === submission.memberId);
  const course = data.courses.find(item => item.id === submission.courseId);
  const latest = getLatestSubmission(data.submissions, submission.memberId, submission.courseId)?.id === id;
  $('#reviewDialogTitle').textContent = `${member?.name || '이름 미상'} · 수료증 검토`;
  $('#reviewDialogBody').innerHTML = `
    <div class="review-meta">${statusBadge(submission.status)}<span>${e(course?.name || '교육 미상')}</span><span>접수 ${formatTime(submission.submittedAt)}</span></div>
    ${!latest ? '<p class="soft-note">이전 제출본입니다. 최신 제출본에서 검토 결과를 변경할 수 있습니다.</p>' : ''}
    <div class="review-grid"><div>
      <div class="file-tabs">${submission.files.map((file, index) => `<button type="button" class="file-tab ${index ? '' : 'active'}" data-preview-file="${e(file.id)}" title="${e(file.name)}">${e(file.name)} · ${formatBytes(file.size)}</button>`).join('')}</div>
      <div id="filePreview" class="file-preview"><div class="empty-state">${e(attachmentDisposalLabel(submission) || '첨부 파일이 없습니다.')}</div></div>
      <div id="fileDownloadActions" class="file-download"></div>${submission.files.length ? '<p class="preview-note">미리보기가 표시되지 않으면 파일을 내려받아 확인하세요. DRM 파일은 제출자에게 기관에서 허용하는 절차로 보안 해제 후 재제출하도록 요청할 수 있습니다.</p>' : ''}
    </div><div class="review-sidebar">
      <h3>제출 내용</h3><div class="review-comment">수료일: ${formatDate(submission.completedOn)}\n${e(submission.comment || '추가 메모가 없습니다.')}</div>
      ${latest ? `<form id="reviewForm"><div class="field"><label for="reviewDecision">검토 결과</label><select id="reviewDecision" name="status"><option value="approved">승인 · 이수 완료</option><option value="needs_revision" ${submission.status === 'needs_revision' ? 'selected' : ''}>보완 요청</option></select></div><div class="field"><label for="reviewNote">검토 메모 / 보완 사유</label><textarea id="reviewNote" name="reviewNote" rows="4" maxlength="2000" placeholder="보완 요청 시 필요한 내용을 입력하세요.">${e(submission.reviewNote || '')}</textarea></div><p id="reviewError" class="field-error" role="alert" hidden></p><button id="saveReviewButton" class="button primary" type="submit" style="width:100%;margin-top:10px">검토 결과 저장</button></form>` : ''}
      <h3 style="margin-top:24px">제출·재제출 이력</h3>${submissionHistory(submission.memberId, submission.courseId, submission.id)}
    </div></div>`;
  if (latest) $('#reviewForm').addEventListener('submit', saveReview);
  if (!$('#reviewDialog').open) openDialog($('#reviewDialog'));
  if (submission.files.length) previewFile(submission.files[0].id);
}
function filePath(fileId) { return `/api/files/${encodeURIComponent(fileId)}`; }
function releasePreview() {
  previewController?.abort(); previewController = null;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
}
async function previewFile(id) {
  const submission = data.submissions.find(item => item.id === reviewSubmissionId);
  const file = submission?.files.find(item => item.id === id);
  if (!file) return;
  releasePreview();
  const controller = new AbortController(); previewController = controller;
  $$('.file-tab', $('#reviewDialog')).forEach(button => button.classList.toggle('active', button.dataset.previewFile === id));
  const preview = $('#filePreview'); preview.innerHTML = '<div class="empty-state" role="status">수료증 파일을 불러오고 있습니다.</div>';
  $('#fileDownloadActions').innerHTML = `<button type="button" class="button secondary" data-file-download="${e(id)}">파일 내려받기</button><button type="button" class="button secondary" data-file-access="${e(id)}">이 파일의 요청 기록</button>`;
  try {
    const response = await fetchStoredFile(filePath(id), {signal: controller.signal, onRetry: () => {
      if (previewController === controller && $('#reviewDialog').open) preview.innerHTML = '<div class="empty-state" role="status">파일을 저장소에 반영 중입니다. 잠시 후 다시 확인합니다.</div>';
    }});
    const blob = await response.blob();
    if (previewController !== controller || !$('#reviewDialog').open) return;
    previewUrl = URL.createObjectURL(blob); preview.replaceChildren();
    if (file.type === 'application/pdf') {
      const frame = document.createElement('iframe'); frame.title = `수료증 미리보기: ${file.name}`; frame.src = previewUrl; preview.append(frame);
    } else if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      const image = document.createElement('img'); image.alt = `수료증: ${file.name}`;
      image.addEventListener('error', () => { preview.innerHTML = '<div class="empty-state" role="alert">미리보기를 불러오지 못했습니다. 파일을 내려받아 확인해 주세요.</div>'; });
      image.src = previewUrl; preview.append(image);
    } else preview.innerHTML = '<div class="empty-state">이 파일은 내려받아 확인해 주세요.</div>';
  } catch (error) {
    if (error.name !== 'AbortError' && previewController === controller) preview.innerHTML = `<div class="empty-state" role="alert">${e(error.message)} 파일을 내려받아 확인해 주세요.</div>`;
  } finally { if (previewController === controller) previewController = null; }
}
$('#reviewDialog').addEventListener('close', () => { releasePreview(); $('#filePreview')?.replaceChildren(); });
async function saveReview(event) {
  event.preventDefault();
  const submission = data.submissions.find(item => item.id === reviewSubmissionId);
  if (!submission) return;
  const fields = new FormData(event.currentTarget);
  const status = fields.get('status'), reviewNote = fields.get('reviewNote').trim();
  setError($('#reviewError'), '');
  if (status === 'needs_revision' && !reviewNote) { setError($('#reviewError'), '부서원이 확인할 보완 사유를 입력해 주세요.'); return; }
  busy($('#saveReviewButton'), true, '검토 결과를 저장하고 있습니다…');
  try {
    await api(`/admin/submissions/${encodeURIComponent(submission.id)}/review`, {method: 'POST', body: {status, reviewNote, version: submission.version}});
    closeDialog($('#reviewDialog')); await loadData(); showToast(status === 'approved' ? '수료증을 승인하고 이수 현황에 반영했습니다.' : '보완 요청을 저장했습니다.');
  } catch (error) { setError($('#reviewError'), error.message); }
  finally { const button = $('#saveReviewButton'); if (button) busy(button, false); }
}
function openRecord(memberId, courseId) {
  const member = data.members.find(item => item.id === memberId), course = data.courses.find(item => item.id === courseId);
  if (!member || !course) return;
  const override = data.overrides.find(item => item.memberId === memberId && item.courseId === courseId);
  const status = getStatus(course, member, data.submissions, data.overrides), latest = getLatestSubmission(data.submissions, memberId, courseId);
  const legacy = member.legacyCompletions?.includes(courseId);
  $('#recordDialogTitle').textContent = `${member.name} · 이수 기록`;
  $('#recordDialogBody').innerHTML = `<p style="margin-top:0"><strong>${e(course.name)}</strong></p><div class="review-meta">${statusBadge(status)}<span>${e(member.team || member.position || '')}</span></div>
    ${legacy ? '<p class="soft-note">이전 대시보드에서 확인한 이수 기록이 보존되어 있습니다. 수료증 첨부는 없는 기존 기록입니다.</p>' : ''}
    ${override ? `<p class="soft-note">담당자 수동 처리: ${e(statusLabel(override.status))}<br>사유: ${e(override.reason)}<br>${formatTime(override.updatedAt)}</p>` : ''}
    ${latest ? `<button type="button" class="button secondary" data-review="${e(latest.id)}">${attachmentDisposalLabel(latest) ? '최신 제출 기록 보기' : `최신 수료증 ${latest.files.length}개 확인`}</button>` : '<p class="muted">첨부된 수료증이 없습니다.</p>'}
    <details style="margin-top:22px"><summary><strong>담당자 수동 처리</strong></summary><p class="form-help">별도로 확인한 이수 내역이나 예외를 사유와 함께 기록합니다. 수료증을 새로 제출하거나 검토하면 해당 제출 결과가 반영됩니다.</p>
      <form id="overrideForm" class="stack" style="margin-top:14px"><div class="field"><label for="overrideStatus">처리 구분</label><select id="overrideStatus" name="status"><option value="approved">이수 완료로 처리</option><option value="not_submitted">미제출 상태로 처리</option><option value="exempt">이 교육 면제</option>${override ? '<option value="clear">수동 처리 해제 · 원래 기록 적용</option>' : ''}</select></div><div class="field"><label for="overrideReason">처리 사유 *</label><textarea id="overrideReason" name="reason" rows="3" required maxlength="2000" placeholder="확인 경위나 예외 사유를 기록하세요."></textarea></div><p id="overrideError" class="field-error" role="alert" hidden></p><button id="saveOverrideButton" type="submit" class="button primary">수동 처리 저장</button></form>
    </details><h3 style="font-size:14px;margin-top:25px">제출 이력</h3>${submissionHistory(memberId, courseId)}`;
  if (override) $('#overrideStatus').value = override.status;
  $('#overrideForm').addEventListener('submit', async event => {
    event.preventDefault(); const fields = new FormData(event.currentTarget), reason = fields.get('reason').trim();
    if (!reason) { setError($('#overrideError'), '처리 사유를 입력해 주세요.'); return; }
    busy($('#saveOverrideButton'), true, '저장하고 있습니다…');
    try {
      await api(`/admin/overrides/${encodeURIComponent(memberId)}/${encodeURIComponent(courseId)}`, {method: 'PUT', body: {status: fields.get('status'), reason, version: override?.version || 0}});
      closeDialog($('#recordDialog')); await loadData(); showToast('수동 처리 내역을 저장했습니다.');
    } catch (error) { setError($('#overrideError'), error.message); }
    finally { const button = $('#saveOverrideButton'); if (button) busy(button, false); }
  });
  openDialog($('#recordDialog'));
}
function openDownload(id) { downloadCourseId = id; $('#downloadCourseName').textContent = courseName(id); $('#downloadForm').reset(); setError($('#downloadError'), ''); openDialog($('#downloadDialog')); }
async function downloadZip(event) {
  event.preventDefault(); if (!downloadCourseId) return;
  const scope = new FormData(event.currentTarget).get('downloadScope'); setError($('#downloadError'), ''); busy($('#downloadZipButton'), true, '수료증을 묶고 있습니다…');
  try {
    await downloadFile(`/admin/courses/${encodeURIComponent(downloadCourseId)}/download?scope=${scope}`, `${courseName(downloadCourseId)}_수료증.zip`);
    closeDialog($('#downloadDialog')); showToast('수료증 ZIP 내려받기를 시작했습니다.');
  } catch (error) { setError($('#downloadError'), error.message); }
  finally { busy($('#downloadZipButton'), false); }
}
async function exportExcel() {
  const {courses, members} = statusRows();
  const rows = [['부서원', '팀', '직급', ...courses.map(course => course.name), '승인 교육 수', '대상 교육 수', '이수율'], ...members.map(member => {
    const progress = getProgress(courses, member, data.submissions, data.overrides);
    return [member.name, member.team || '', member.position || '', ...courses.map(course => statusLabel(getStatus(course, member, data.submissions, data.overrides))), progress.approved, progress.total, `${progress.percent}%`];
  })];
  busy($('#exportExcelButton'), true, '엑셀을 만들고 있습니다…');
  try { await downloadXlsx(rows, `${$('#yearFilter').value}년_교육이수현황.xlsx`); showToast('엑셀 현황을 내려받았습니다.'); }
  catch (error) { showToast(error.message, 'error'); }
  finally { busy($('#exportExcelButton'), false); }
}

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault(); setError($('#loginError'), ''); busy($('#loginButton'), true, '로그인 중…');
  try { await api('/admin/login', {method: 'POST', body: {password: $('#passwordInput').value}}); $('#passwordInput').value = ''; await enterDashboard(); }
  catch (error) { setError($('#loginError'), error.message); }
  finally { busy($('#loginButton'), false); }
});
$('#logoutButton').addEventListener('click', async () => {
  try { await api('/admin/logout', {method: 'POST'}); $$('dialog[open]').forEach(closeDialog); data = {courses: [], members: [], submissions: [], overrides: [], audit: []}; resetFileAccess(); showLogin(); }
  catch (error) { showToast(error.message, 'error'); }
});
$('#refreshButton').addEventListener('click', () => { void loadData({toast: true}).catch(() => {}); });
for (const id of ['yearFilter', 'periodFilter', 'reviewStatusFilter', 'courseVisibilityFilter', 'memberActiveFilter']) $(`#${id}`).addEventListener('change', render);
$('#adminSearch').addEventListener('input', render);
$('#auditTypeFilter').addEventListener('change', () => {
  resetFileAccess(); renderAudit();
  if ($('#auditTypeFilter').value === 'files') void loadFileAccess();
});
$('#fileAccessFilterForm').addEventListener('submit', event => { event.preventDefault(); void loadFileAccess(); });
$('#fileAccessMoreButton').addEventListener('click', () => { void loadFileAccess({more:true}); });
$('#newCourseButton').addEventListener('click', () => openCourse());
document.addEventListener('bulk-course-review', async event => {
  try {
    if (!data.courses.some(course => course.id === event.detail)) await loadData();
    if (data.courses.some(course => course.id === event.detail)) openCourse(event.detail);
    else showToast('목록을 새로고침한 뒤 다시 선택하세요.', 'info');
  } catch (error) { showToast(error.message, 'error'); }
});
$('#newMemberButton').addEventListener('click', () => openMember());
$('#editMemberOrderButton').addEventListener('click', openMemberOrder);
$('#editDepartmentChartButton').addEventListener('click', openDepartmentChart);
$('#reloadDepartmentChartButton').addEventListener('click', reloadDepartmentChart);
$('#departmentChartForm').addEventListener('submit', saveDepartmentChart);
$('#departmentChartDialog').addEventListener('cancel', event => { if (departmentChartBusy) event.preventDefault(); });
$('#departmentLeader').addEventListener('change', event => {
  if (departmentChartBusy) return;
  departmentChartDraft.leaderId = event.target.value;
  for (const team of departmentChartDraft.teams) team.memberIds = team.memberIds.filter(id => id !== departmentChartDraft.leaderId);
  renderDepartmentAssignments(); renderDepartmentPreview();
});
$('#departmentTeamFields').addEventListener('input', event => {
  const id = event.target.dataset.departmentTeam;
  if (!id || departmentChartBusy) return;
  const index = departmentChartDraft.teams.findIndex(team => team.id === id);
  if (index < 0) return;
  departmentChartDraft.teams[index].name = event.target.value;
  for (const option of $$('[data-department-option]')) if (option.dataset.departmentOption === id) option.textContent = event.target.value || `${index + 1}팀`;
  renderDepartmentPreview();
});
$('#departmentAssignmentBody').addEventListener('change', event => {
  const id = event.target.dataset.departmentMember;
  if (!id || id === departmentChartDraft.leaderId || departmentChartBusy) return;
  for (const team of departmentChartDraft.teams) team.memberIds = team.memberIds.filter(memberId => memberId !== id);
  const target = departmentChartDraft.teams.find(team => team.id === event.target.value);
  if (target) target.memberIds.push(id);
  renderDepartmentPreview();
});
$('#reloadMemberOrderButton').addEventListener('click', reloadMemberOrder);
$('#memberOrderForm').addEventListener('submit', saveMemberOrder);
$('#memberOrderDialog').addEventListener('cancel', event => { if (memberOrderBusy) event.preventDefault(); });
$('#memberOrderList').addEventListener('keydown', event => {
  const input = event.target.closest('[data-order-position]');
  if (!input || event.key !== 'Enter') return;
  event.preventDefault(); applyMemberOrderPositions(input.dataset.orderPosition, true);
});
$('#memberOrderList').addEventListener('focusout', event => {
  if (!event.target.matches('[data-order-position]') || !event.target.isConnected || memberOrderBusy || memberOrderRendering) return;
  if (event.relatedTarget?.closest('[data-close="memberOrderDialog"], #reloadMemberOrderButton')) return;
  applyMemberOrderPositions(event.relatedTarget?.dataset.orderPosition || null);
});
$('#memberOrderList').addEventListener('dragstart', event => {
  const row = event.target.closest('[data-order-member]');
  if (memberOrderBusy || event.target.closest('input, button') || !row || !memberOrderDraft.includes(row.dataset.orderMember)) { event.preventDefault(); return; }
  if (!$('#memberOrderForm').checkValidity()) { event.preventDefault(); return; }
  memberOrderDraggingId = row.dataset.orderMember;
  event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', memberOrderDraggingId);
});
$('#memberOrderList').addEventListener('dragover', event => {
  event.preventDefault(); if (memberOrderBusy || !memberOrderDraggingId) return;
  event.dataTransfer.dropEffect = 'move';
  const row = event.target.closest('[data-order-member]');
  $$('#memberOrderList .is-drag-target').forEach(item => item.classList.remove('is-drag-target'));
  if (row && row.dataset.orderMember !== memberOrderDraggingId) row.classList.add('is-drag-target');
});
$('#memberOrderList').addEventListener('drop', event => {
  event.preventDefault(); if (memberOrderBusy || !memberOrderDraggingId) return;
  const row = event.target.closest('[data-order-member]');
  if (row) moveMemberOrder(memberOrderDraggingId, memberOrderDraft.indexOf(row.dataset.orderMember));
  memberOrderDraggingId = null;
});
$('#memberOrderList').addEventListener('dragend', () => {
  memberOrderDraggingId = null;
  $$('#memberOrderList .is-drag-target').forEach(item => item.classList.remove('is-drag-target'));
});
$('#courseForm').addEventListener('submit', saveCourse);
$('#memberForm').addEventListener('submit', saveMember);
$('#memberExemptionForm').addEventListener('submit', saveMemberExemptions);
$('#reloadMemberExemptionsButton').addEventListener('click', reloadMemberExemptions);
for (const id of ['memberExemptionYear', 'memberExemptionQuarter']) $(`#${id}`).addEventListener('change', renderMemberExemptions);
$('#memberExemptionList').addEventListener('change', event => {
  const state = memberExemptions;
  const entry = state?.entries.get(event.target.value);
  if (!entry || state.busy) return;
  if (event.target.checked === entry.exempt) state.changes.delete(event.target.value);
  else state.changes.set(event.target.value, event.target.checked);
  renderMemberExemptionFooter();
});
$('#memberExemptionDialog').addEventListener('cancel', event => { if (memberExemptions?.busy) event.preventDefault(); });
$('#memberExemptionDialog').addEventListener('close', () => { if (!$('#memberExemptionDialog').open) memberExemptions = null; });
$('#downloadForm').addEventListener('submit', downloadZip);
$('#openCertificateDisposalButton').addEventListener('click', openCertificateDisposal);
$('#certificateDisposalCourse').addEventListener('change', renderCertificateDisposal);
$('#selectAllCertificateDisposal').addEventListener('change', event => {
  const {selected} = certificateDisposal;
  for (const row of disposalRowsInView()) {
    if (event.target.checked) selected.add(row.id);
    else selected.delete(row.id);
  }
  renderCertificateDisposal();
});
$('#certificateDisposalRows').addEventListener('change', event => {
  const {selected} = certificateDisposal;
  const {value,checked} = event.target;
  if (checked) selected.add(value);
  else selected.delete(value);
  renderCertificateDisposal();
  $$('#certificateDisposalRows input').find(input => input.value === value)?.focus();
});
$('#backCertificateDisposalButton').addEventListener('click', () => {
  certificateDisposal.confirming = false;
  renderCertificateDisposal();
  $('#certificateDisposalCourse').focus();
});
$('#certificateDisposalDialog').addEventListener('cancel', event => { if (certificateDisposal?.busy) event.preventDefault(); });
$('#certificateDisposalDialog').addEventListener('close', () => {
  if (!$('#certificateDisposalDialog').open) {
    certificateDisposal = null;
    $('#certificateDisposalRows').replaceChildren();
  }
});
$('#certificateDisposalForm').addEventListener('submit', submitCertificateDisposal);
$('#exportExcelButton').addEventListener('click', exportExcel);
$('#coursePeriodType').addEventListener('change', () => updateCoursePeriod());
$('#courseTargetMode').addEventListener('change', () => { $('#targetMembersField').hidden = $('#courseTargetMode').value !== 'selected'; });
$('#courseDeadline').addEventListener('change', () => { if (!$('#courseSubmissionDeadline').value) $('#courseSubmissionDeadline').value = $('#courseDeadline').value; });

document.addEventListener('click', async event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  if (button.dataset.tab) switchTab(button.dataset.tab);
  if (button.dataset.close) closeDialog($(`#${button.dataset.close}`));
  if (button.dataset.courseEdit) openCourse(button.dataset.courseEdit);
  if (button.dataset.courseCopy) openCourse(button.dataset.courseCopy, true);
  if (button.dataset.courseDownload) openDownload(button.dataset.courseDownload);
  if (button.dataset.memberEdit) openMember(button.dataset.memberEdit);
  if (button.dataset.memberExemptions) openMemberExemptions(button.dataset.memberExemptions);
  if (button.dataset.recordMember) openRecord(button.dataset.recordMember, button.dataset.recordCourse);
  if (button.dataset.review) { if ($('#recordDialog').open) closeDialog($('#recordDialog')); openReview(button.dataset.review); }
  if (button.dataset.previewFile) previewFile(button.dataset.previewFile);
  if (button.dataset.fileAccess) {
    closeDialog($('#reviewDialog'));
    $('#auditTypeFilter').value = 'files';
    $('#fileAccessId').value = button.dataset.fileAccess;
    resetFileAccess(); switchTab('audit', true);
  }
  if (button.dataset.fileDownload) {
    const file = data.submissions.find(item => item.id === reviewSubmissionId)?.files.find(item => item.id === button.dataset.fileDownload);
    if (file) { busy(button, true, '내려받는 중…'); try { await downloadFile(`/files/${encodeURIComponent(file.id)}?download=1`, file.name); } catch (error) { showToast(error.message, 'error'); } finally { busy(button, false); } }
  }
});
$('.admin-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault(); const tabs = ['overview', 'review', 'courses', 'members', 'status', 'audit'], current = tabs.indexOf(currentTab);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  switchTab(tabs[next], true);
});
async function boot() {
  try { const session = await api('/admin/session'); if (session.authenticated) await enterDashboard(); }
  catch (error) { setError($('#loginError'), `서버에 연결하지 못했습니다. ${error.message}`); }
}
initCertificateImport({getData:() => data, reloadData:loadData, viewStatus:year => {
  if (year) $('#yearFilter').value = String(year);
  $('#periodFilter').value = 'all';
  $('#adminSearch').value = '';
  switchTab('status', true);
}});
void boot();
