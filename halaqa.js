/* حلقة القرآن الكريم - إضافة مستقلة لموقع حاسب نفسك */
'use strict';
let halaqaDashboardCache = null;
let halaqaStudentSession = null;
let halaqaStudentCredentials = null;
let halaqaInitialized = false;

function halaqaEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function halaqaSaudiDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const v = {}; parts.forEach(x => v[x.type] = x.value);
  return `${v.year}-${v.month}-${v.day}`;
}
function halaqaSetStatus(id, message, isError=false) {
  const el = $(id); if (!el) return;
  el.textContent = message;
  el.style.color = isError ? '#b42318' : '';
}
async function halaqaIsAdmin() {
  try { const user = await currentUser(); return !!user && user.id === SUPPORT_ADMIN_ID; }
  catch (_) { return false; }
}
async function initHalaqa() {
  if (!sb) { halaqaSetStatus('halaqaStudentStatus','خدمة الحلقات غير متاحة حالياً.'); return; }
  if ($('halaqaAssignmentDate') && !$('halaqaAssignmentDate').value) $('halaqaAssignmentDate').value = halaqaSaudiDate();
  const admin = await halaqaIsAdmin();
  if ($('halaqaAdminPanel')) $('halaqaAdminPanel').style.display = admin ? 'block' : 'none';
  ['halaqaEvalDate','halaqaAttendanceDate','halaqaDayDate'].forEach(id=>{const el=$(id);if(el&&!el.value)el.value=halaqaSaudiDate();});
  if (admin) await halaqaLoadDashboard();
}
async function halaqaLoadStudents() {
  const code = $('halaqaCode')?.value.trim().toUpperCase();
  if (!code) { halaqaSetStatus('halaqaStudentStatus','أدخل كود الحلقة أولاً.',true); return; }
  halaqaSetStatus('halaqaStudentStatus','جارٍ البحث عن الحلقة...');
  $('halaqaNameArea').style.display = 'none';
  const {data,error} = await sb.rpc('halaqa_list_students', {p_code:code});
  if (error) { console.warn('Halaqa list students:',error); halaqaSetStatus('halaqaStudentStatus','تعذر العثور على الحلقة. تأكد من الكود أو من إعداد قاعدة البيانات.',true); return; }
  const students = Array.isArray(data) ? data : (data?.students || []);
  if (!students.length) { halaqaSetStatus('halaqaStudentStatus','لا يوجد طلاب مسجلون في هذه الحلقة حتى الآن.',true); return; }
  const select = $('halaqaStudentSelect');
  select.innerHTML = '<option value="">اختر اسمك</option>' + students.map(s => `<option value="${halaqaEscape(s.id)}">${halaqaEscape(s.name)}</option>`).join('');
  $('halaqaNameArea').style.display = 'block';
  halaqaSetStatus('halaqaStudentStatus','اختر اسمك وأدخل رقمك السري.');
}
async function halaqaStudentLogin() {
  const code = $('halaqaCode')?.value.trim().toUpperCase();
  const studentId = $('halaqaStudentSelect')?.value;
  const pin = $('halaqaPin')?.value || '';
  if (!code || !studentId || !pin) { halaqaSetStatus('halaqaStudentStatus','أكمل كود الحلقة والاسم والرقم السري.',true); return; }
  halaqaSetStatus('halaqaStudentStatus','جارٍ التحقق من بيانات الدخول...');
  const {data,error} = await sb.rpc('halaqa_student_login', {p_code:code,p_student_id:studentId,p_pin:pin});
  if (error || !data?.success) { console.warn('Halaqa student login:',error || data); halaqaSetStatus('halaqaStudentStatus',data?.message || 'البيانات غير صحيحة. تأكد من الاسم والرقم السري.',true); return; }
  halaqaStudentSession = data;
  halaqaStudentCredentials = {code,studentId,pin};
  $('halaqaStudentLogin').style.display = 'none';
  const page = $('halaqaStudentPage'); page.style.display = 'block';
  const today = data.today || {}, tomorrow = data.tomorrow || {};
  page.innerHTML = `<div class="tile" style="margin-top:12px"><h3>أهلاً ${halaqaEscape(data.student_name)}</h3><p class="muted">${halaqaEscape(data.halaqa_title || 'حلقة القرآن الكريم')}</p></div>
    <div class="tile" style="margin-top:12px"><h3>📖 تسميع اليوم</h3><p><strong>الحفظ:</strong><br>${halaqaEscape(today.memorization || 'لم يُحدد بعد')}</p><p><strong>المراجعة:</strong><br>${halaqaEscape(today.revision || 'لم تُحدد بعد')}</p>${today.note ? `<p><strong>ملاحظات المعلم:</strong><br>${halaqaEscape(today.note)}</p>` : ''}</div>
    <div class="tile" style="margin-top:12px"><h3>🌙 تسميع الغد</h3><p><strong>الحفظ:</strong><br>${halaqaEscape(tomorrow.memorization || 'لم يُحدد بعد')}</p><p><strong>المراجعة:</strong><br>${halaqaEscape(tomorrow.revision || 'لم تُحدد بعد')}</p>${tomorrow.note ? `<p><strong>ملاحظات المعلم:</strong><br>${halaqaEscape(tomorrow.note)}</p>` : ''}</div>
    <div id="halaqaStudentHistory" class="tile" style="margin-top:12px"><h3>📚 التسميعات السابقة</h3><p class="muted">جارٍ تحميل السجل...</p></div><div id="halaqaStudentAttendanceHistory" class="tile" style="margin-top:12px"><h3>📅 سجل الحضور</h3></div><p class="muted" style="text-align:center;margin-top:14px">🌱 القرآن نور، وكل يوم مع القرآن إنجاز يستحق الفخر.</p>
    <button type="button" class="secondary" style="width:100%;margin-top:12px" onclick="halaqaStudentLogout()">تسجيل الخروج من الحلقة</button>`;
  halaqaLoadStudentHistory();
}
function halaqaStudentLogout() {
  halaqaStudentSession = null;
  halaqaStudentCredentials = null;
  if ($('halaqaPin')) $('halaqaPin').value = '';
  if ($('halaqaStudentPage')) { $('halaqaStudentPage').innerHTML=''; $('halaqaStudentPage').style.display='none'; }
  if ($('halaqaStudentLogin')) $('halaqaStudentLogin').style.display='block';
  halaqaSetStatus('halaqaStudentStatus','تم تسجيل الخروج من الحلقة.');
}
async function halaqaLoadDashboard() {
  if (!(await halaqaIsAdmin())) { halaqaSetStatus('halaqaCreateStatus','غير مصرح لك بإدارة الحلقات.',true); return; }
  const {data,error} = await sb.rpc('halaqa_admin_dashboard');
  if (error) { console.warn('Halaqa dashboard:',error); halaqaSetStatus('halaqaCreateStatus','تعذر تحميل لوحة الإدارة. تأكد من تشغيل ملف SQL المرفق في Supabase.',true); return; }
  halaqaDashboardCache = Array.isArray(data) ? data : (data?.classes || []);
  const classSelect = $('halaqaClassSelect');
  if (classSelect) classSelect.innerHTML = '<option value="">اختر الحلقة</option>' + halaqaDashboardCache.map(c=>`<option value="${halaqaEscape(c.id)}">${halaqaEscape(c.title)} — ${halaqaEscape(c.code)}</option>`).join('');
  const allStudents = halaqaDashboardCache.flatMap(c=>(c.students||[]).map(st=>({...st,class_title:c.title,code:c.code})));
  const studentSelect = $('halaqaAssignmentStudent');
  if (studentSelect) studentSelect.innerHTML = '<option value="">اختر الطالب</option>' + allStudents.map(st=>`<option value="${halaqaEscape(st.id)}">${halaqaEscape(st.name)} — ${halaqaEscape(st.class_title)}</option>`).join('');
  ['halaqaEvalStudent','halaqaAttendanceStudent'].forEach(id=>{const el=$(id);if(el){const prev=el.value;el.innerHTML='<option value="">اختر الطالب</option>'+allStudents.map(st=>`<option value="${halaqaEscape(st.id)}">${halaqaEscape(st.name)} — ${halaqaEscape(st.class_title)}</option>`).join('');if(allStudents.some(st=>st.id===prev))el.value=prev;}});
  const manageSelect = $('halaqaManageStudent');
  if (manageSelect) { const previous = manageSelect.value; manageSelect.innerHTML = '<option value="">اختر الطالب</option>' + allStudents.map(st=>`<option value="${halaqaEscape(st.id)}">${halaqaEscape(st.name)} — ${halaqaEscape(st.class_title)}</option>`).join(''); if (allStudents.some(st=>st.id===previous)) manageSelect.value=previous; }
  const list = $('halaqaAdminList');
  if (list) list.innerHTML = halaqaDashboardCache.length ? halaqaDashboardCache.map(c=>`<div class="tile" style="margin:10px 0"><strong>${halaqaEscape(c.title)}</strong><p>كود الحلقة: <strong>${halaqaEscape(c.code)}</strong></p><p class="muted">عدد الطلاب: ${(c.students||[]).length}</p>${(c.students||[]).map(st=>`<div style="padding:6px 0;border-top:1px solid #e8e1d2">${halaqaEscape(st.name)}</div>`).join('')}</div>`).join('') : 'لم تنشئ أي حلقة بعد.';
}
async function halaqaCreateClass() {
  if (!(await halaqaIsAdmin())) return halaqaSetStatus('halaqaCreateStatus','غير مصرح لك بهذا الإجراء.',true);
  const title = $('halaqaNewTitle')?.value.trim();
  if (!title) return halaqaSetStatus('halaqaCreateStatus','اكتب اسم الحلقة أولاً.',true);
  const {data,error} = await sb.rpc('halaqa_admin_create_class',{p_title:title});
  if (error) { console.warn(error); return halaqaSetStatus('halaqaCreateStatus','تعذر إنشاء الحلقة: '+error.message,true); }
  $('halaqaNewTitle').value='';
  halaqaSetStatus('halaqaCreateStatus',`تم إنشاء الحلقة بنجاح. كود الحلقة: ${data.code} — احتفظ به وشاركه مع الطلاب.`);
  await halaqaLoadDashboard();
}
async function halaqaAddStudent() {
  if (!(await halaqaIsAdmin())) return halaqaSetStatus('halaqaAddStudentStatus','غير مصرح لك بهذا الإجراء.',true);
  const classId=$('halaqaClassSelect')?.value, name=$('halaqaNewStudentName')?.value.trim(), pin=$('halaqaNewStudentPin')?.value||'';
  if (!classId || !name || pin.length<4) return halaqaSetStatus('halaqaAddStudentStatus','اختر الحلقة واكتب اسم الطالب ورقماً سرياً من 4 خانات على الأقل.',true);
  const {data,error}=await sb.rpc('halaqa_admin_add_student',{p_halaqa_id:classId,p_name:name,p_pin:pin});
  if(error){console.warn(error);return halaqaSetStatus('halaqaAddStudentStatus','تعذرت إضافة الطالب: '+error.message,true);}
  $('halaqaNewStudentName').value='';$('halaqaNewStudentPin').value='';
  halaqaSetStatus('halaqaAddStudentStatus','تمت إضافة الطالب بنجاح. أعطه كود الحلقة ورقمه السري بشكل خاص.');
  await halaqaLoadDashboard();
}
async function halaqaSaveAssignment() {
  if (!(await halaqaIsAdmin())) return halaqaSetStatus('halaqaAssignmentStatus','غير مصرح لك بهذا الإجراء.',true);
  const studentId=$('halaqaAssignmentStudent')?.value, targetDate=$('halaqaAssignmentDate')?.value;
  const memorization=$('halaqaMemorization')?.value.trim()||'', revision=$('halaqaRevision')?.value.trim()||'', note=$('halaqaNote')?.value.trim()||'';
  if(!studentId||!targetDate||(!memorization&&!revision&&!note)) return halaqaSetStatus('halaqaAssignmentStatus','اختر الطالب والتاريخ وأدخل الحفظ أو المراجعة أو الملاحظة.',true);
  const {error}=await sb.rpc('halaqa_admin_set_assignment',{p_student_id:studentId,p_target_date:targetDate,p_memorization:memorization,p_revision:revision,p_note:note});
  if(error){console.warn(error);return halaqaSetStatus('halaqaAssignmentStatus','تعذر حفظ التسميع: '+error.message,true);}
  $('halaqaMemorization').value='';$('halaqaRevision').value='';$('halaqaNote').value='';
  halaqaSetStatus('halaqaAssignmentStatus','تم حفظ التسميع بنجاح، وسيظهر للطالب في صفحته.');
}

// تعديل بيانات الطالب أو تغيير رقمه السري
async function halaqaAdminUpdateStudent() {
  if (!(await halaqaIsAdmin())) return halaqaSetStatus('halaqaStudentManageStatus','غير مصرح لك بهذا الإجراء.',true);
  const studentId = $('halaqaManageStudent')?.value;
  const name = $('halaqaEditStudentName')?.value.trim() || '';
  const pin = $('halaqaEditStudentPin')?.value || '';
  if (!studentId) return halaqaSetStatus('halaqaStudentManageStatus','اختر الطالب أولاً.',true);
  if (!name && !pin) return halaqaSetStatus('halaqaStudentManageStatus','أدخل الاسم الجديد أو الرقم السري الجديد.',true);
  if (pin && pin.length < 4) return halaqaSetStatus('halaqaStudentManageStatus','الرقم السري يجب أن يكون 4 خانات على الأقل.',true);
  const {error} = await sb.rpc('halaqa_admin_update_student',{p_student_id:studentId,p_name:name || null,p_pin:pin || null});
  if (error) { console.warn(error); return halaqaSetStatus('halaqaStudentManageStatus','تعذر تعديل بيانات الطالب: '+error.message,true); }
  $('halaqaEditStudentName').value=''; $('halaqaEditStudentPin').value='';
  halaqaSetStatus('halaqaStudentManageStatus','تم تحديث بيانات الطالب بنجاح.');
  await halaqaLoadDashboard();
}

// حذف الطالب نهائياً مع سجل تسميعه بعد تأكيد المعلم
async function halaqaAdminDeleteStudent() {
  if (!(await halaqaIsAdmin())) return halaqaSetStatus('halaqaStudentManageStatus','غير مصرح لك بهذا الإجراء.',true);
  const studentId = $('halaqaManageStudent')?.value;
  if (!studentId) return halaqaSetStatus('halaqaStudentManageStatus','اختر الطالب أولاً.',true);
  const student = halaqaDashboardCache?.flatMap(c=>c.students||[]).find(s=>s.id===studentId);
  const studentName = student?.name || 'هذا الطالب';
  if (!confirm(`هل أنت متأكد من حذف ${studentName} نهائياً؟ سيتم حذف سجل تسميعه أيضاً ولا يمكن التراجع.`)) return;
  const {error} = await sb.rpc('halaqa_admin_delete_student',{p_student_id:studentId});
  if (error) { console.warn(error); return halaqaSetStatus('halaqaStudentManageStatus','تعذر حذف الطالب: '+error.message,true); }
  halaqaSetStatus('halaqaStudentManageStatus','تم حذف الطالب وسجل تسميعه.');
  await halaqaLoadDashboard();
}


// تقييم مستقل للحفظ والمراجعة
async function halaqaSaveEvaluation(){
  if(!(await halaqaIsAdmin()))return halaqaSetStatus('halaqaEvalStatus','غير مصرح لك بهذا الإجراء.',true);
  const studentId=$('halaqaEvalStudent')?.value,date=$('halaqaEvalDate')?.value;
  const memErrors=Number($('halaqaMemErrors')?.value||0),revErrors=Number($('halaqaRevErrors')?.value||0);
  if(!studentId||!date)return halaqaSetStatus('halaqaEvalStatus','اختر الطالب والتاريخ.',true);
  if(!Number.isInteger(memErrors)||memErrors<0||!Number.isInteger(revErrors)||revErrors<0)return halaqaSetStatus('halaqaEvalStatus','أدخل عدداً صحيحاً غير سالب للأخطاء.',true);
  const {error}=await sb.rpc('halaqa_admin_save_evaluation',{p_student_id:studentId,p_target_date:date,p_memorization_rating:$('halaqaMemRating').value||null,p_memorization_errors:memErrors,p_memorization_teacher_note:$('halaqaMemTeacherNote').value.trim(),p_revision_rating:$('halaqaRevRating').value||null,p_revision_errors:revErrors,p_revision_teacher_note:$('halaqaRevTeacherNote').value.trim(),p_recitation_status:$('halaqaRecitationStatus').value});
  if(error)return halaqaSetStatus('halaqaEvalStatus','تعذر حفظ التقييم. تأكد من تشغيل ملف الترقية SQL وأن واجب هذا التاريخ موجود. '+error.message,true);
  halaqaSetStatus('halaqaEvalStatus','تم حفظ تقييم الحفظ والمراجعة بنجاح.');
}
async function halaqaSaveAttendance(){
  if(!(await halaqaIsAdmin()))return halaqaSetStatus('halaqaAttendanceMsg','غير مصرح لك بهذا الإجراء.',true);
  const studentId=$('halaqaAttendanceStudent')?.value,date=$('halaqaAttendanceDate')?.value,status=$('halaqaAttendanceStatus')?.value,note=$('halaqaAttendanceNote')?.value.trim()||'';
  if(!studentId||!date)return halaqaSetStatus('halaqaAttendanceMsg','اختر الطالب والتاريخ.',true);
  const {error}=await sb.rpc('halaqa_admin_mark_attendance',{p_student_id:studentId,p_attendance_date:date,p_attendance_status:status,p_note:note});
  if(error)return halaqaSetStatus('halaqaAttendanceMsg','تعذر حفظ الحضور: '+error.message,true);
  halaqaSetStatus('halaqaAttendanceMsg','تم حفظ حالة الحضور بنجاح.');
}
async function halaqaLoadDayRegister(){
  if(!(await halaqaIsAdmin()))return;
  const date=$('halaqaDayDate')?.value;if(!date)return halaqaSetStatus('halaqaCreateStatus','اختر التاريخ أولاً.',true);
  const box=$('halaqaDayRegister');box.textContent='جارٍ تحميل السجل...';
  const {data,error}=await sb.rpc('halaqa_admin_get_day',{p_date:date});
  if(error){box.textContent='تعذر تحميل السجل: '+error.message;return;}
  const rows=Array.isArray(data)?data:[];
  box.innerHTML=rows.map(r=>`<div class="tile" style="margin:8px 0"><strong>${halaqaEscape(r.student_name)}</strong><p>الحفظ: ${halaqaEscape(r.memorization||'—')} | المراجعة: ${halaqaEscape(r.revision||'—')}</p><p>التقييم: ${halaqaEscape(r.memorization_rating||'لم يقيّم')} / ${halaqaEscape(r.revision_rating||'لم تقيّم')}</p><p>الحضور: ${halaqaEscape(r.attendance_status||'لم يسجل')}</p></div>`).join('')||'لا توجد بيانات لهذا التاريخ.';
}
async function halaqaLoadStudentHistory(){
  if(!halaqaStudentCredentials)return;
  const c=halaqaStudentCredentials;
  const {data,error}=await sb.rpc('halaqa_student_history',{p_code:c.code,p_student_id:c.studentId,p_pin:c.pin});
  const box=$('halaqaStudentHistory'),att=$('halaqaStudentAttendanceHistory');
  if(error||!data?.success){if(box)box.innerHTML='<h3>📚 التسميعات السابقة</h3><p class="muted">تعذر تحميل السجل حالياً.</p>';return;}
  if(box){const rows=data.assignments||[];box.innerHTML='<h3>📚 التسميعات السابقة</h3>'+(rows.length?rows.map(r=>`<div style="border-top:1px solid #ddd;padding:9px 0"><strong>${halaqaEscape(r.date)}</strong><p>الحفظ: ${halaqaEscape(r.memorization||'—')} — ${halaqaEscape(r.memorization_rating||'لم يقيّم')}</p><p>أخطاء الحفظ: ${Number(r.memorization_errors||0)} | ملاحظة المعلم: ${halaqaEscape(r.memorization_teacher_note||'—')}</p><p>المراجعة: ${halaqaEscape(r.revision||'—')} — ${halaqaEscape(r.revision_rating||'لم تقيّم')}</p><p>أخطاء المراجعة: ${Number(r.revision_errors||0)} | ملاحظة المعلم: ${halaqaEscape(r.revision_teacher_note||'—')}</p><p>الحالة: ${r.recitation_status==='completed'?'تم التسميع':r.recitation_status==='missed'?'لم يسمّع':'مجدول'}</p></div>`).join(''):'<p class="muted">لا توجد تسميعات سابقة حتى الآن.</p>');}
  if(att){const rows=data.attendance||[];att.innerHTML='<h3>📅 سجل الحضور</h3>'+(rows.length?rows.map(r=>`<p>${halaqaEscape(r.date)} — <strong>${halaqaEscape(r.status)}</strong>${r.note?' — '+halaqaEscape(r.note):''}</p>`).join(''):'<p class="muted">لا يوجد سجل حضور بعد.</p>');}
}
