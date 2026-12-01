
-- وظائف إدارة بيانات الطالب (تعديل الاسم/الرقم السري وحذف الطالب)
create or replace function public.halaqa_admin_update_student(
  p_student_id uuid, p_name text default null, p_pin text default null
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, auth
as $$
begin
  if not public.halaqa_is_site_admin() then raise exception 'غير مصرح لك بهذا الإجراء'; end if;
  if p_name is null and p_pin is null then raise exception 'أدخل الاسم الجديد أو الرقم السري الجديد'; end if;
  if p_name is not null and char_length(trim(p_name)) not between 2 and 100 then raise exception 'اسم الطالب غير صالح'; end if;
  if p_pin is not null and char_length(p_pin) not between 4 and 32 then raise exception 'الرقم السري يجب أن يكون بين 4 و32 خانة'; end if;
  update public.halaqa_students set
    name=coalesce(trim(p_name),name),
    pin_hash=case when p_pin is not null then extensions.crypt(p_pin,extensions.gen_salt('bf')) else pin_hash end
  where id=p_student_id and active=true;
  if not found then raise exception 'الطالب غير موجود أو غير نشط'; end if;
  return jsonb_build_object('success',true);
end;
$$;

create or replace function public.halaqa_admin_delete_student(p_student_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, auth
as $$
begin
  if not public.halaqa_is_site_admin() then raise exception 'غير مصرح لك بهذا الإجراء'; end if;
  delete from public.halaqa_students where id=p_student_id;
  if not found then raise exception 'الطالب غير موجود'; end if;
  return jsonb_build_object('success',true);
end;
$$;
revoke all on function public.halaqa_admin_update_student(uuid,text,text) from public, anon;
revoke all on function public.halaqa_admin_delete_student(uuid) from public, anon;
grant execute on function public.halaqa_admin_update_student(uuid,text,text) to authenticated;
grant execute on function public.halaqa_admin_delete_student(uuid) to authenticated;

-- ترقية نظام حلقة القرآن: تقييم الحفظ والمراجعة + الأرشيف + الحضور والغياب
-- شغّل هذا الملف مرة واحدة بعد ملفات إعداد الحلقة السابقة.

alter table public.halaqa_assignments
  add column if not exists memorization_rating text,
  add column if not exists memorization_errors integer not null default 0,
  add column if not exists memorization_teacher_note text not null default '',
  add column if not exists revision_rating text,
  add column if not exists revision_errors integer not null default 0,
  add column if not exists revision_teacher_note text not null default '',
  add column if not exists recitation_status text not null default 'scheduled';

alter table public.halaqa_assignments
  drop constraint if exists halaqa_memorization_rating_check;
alter table public.halaqa_assignments
  add constraint halaqa_memorization_rating_check
  check (memorization_rating is null or memorization_rating in ('ممتاز','جيد جداً','جيد','مقبول'));
alter table public.halaqa_assignments
  drop constraint if exists halaqa_revision_rating_check;
alter table public.halaqa_assignments
  add constraint halaqa_revision_rating_check
  check (revision_rating is null or revision_rating in ('ممتاز','جيد جداً','جيد','مقبول'));
alter table public.halaqa_assignments
  drop constraint if exists halaqa_recitation_status_check;
alter table public.halaqa_assignments
  add constraint halaqa_recitation_status_check
  check (recitation_status in ('scheduled','completed','missed'));

create table if not exists public.halaqa_attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.halaqa_students(id) on delete cascade,
  attendance_date date not null,
  attendance_status text not null check (attendance_status in ('حاضر','غائب','متأخر','بعذر')),
  note text not null default '',
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(student_id, attendance_date)
);

alter table public.halaqa_attendance enable row level security;
revoke all on public.halaqa_attendance from anon, authenticated;

create or replace function public.halaqa_admin_save_evaluation(
  p_student_id uuid,
  p_target_date date,
  p_memorization_rating text default null,
  p_memorization_errors integer default 0,
  p_memorization_teacher_note text default '',
  p_revision_rating text default null,
  p_revision_errors integer default 0,
  p_revision_teacher_note text default '',
  p_recitation_status text default 'completed'
) returns jsonb
language plpgsql security definer
set search_path = public, auth
as $$
declare v_id uuid;
begin
  if not public.halaqa_is_site_admin() then raise exception 'غير مصرح لك بهذا الإجراء'; end if;
  if p_target_date is null then raise exception 'التاريخ مطلوب'; end if;
  if coalesce(p_memorization_errors,0) < 0 or coalesce(p_revision_errors,0) < 0 then raise exception 'عدد الأخطاء لا يمكن أن يكون سالباً'; end if;
  if p_memorization_rating is not null and p_memorization_rating not in ('ممتاز','جيد جداً','جيد','مقبول') then raise exception 'تقييم الحفظ غير صحيح'; end if;
  if p_revision_rating is not null and p_revision_rating not in ('ممتاز','جيد جداً','جيد','مقبول') then raise exception 'تقييم المراجعة غير صحيح'; end if;
  if p_recitation_status not in ('scheduled','completed','missed') then raise exception 'حالة التسميع غير صحيحة'; end if;
  update public.halaqa_assignments set
    memorization_rating=p_memorization_rating,
    memorization_errors=coalesce(p_memorization_errors,0),
    memorization_teacher_note=coalesce(p_memorization_teacher_note,''),
    revision_rating=p_revision_rating,
    revision_errors=coalesce(p_revision_errors,0),
    revision_teacher_note=coalesce(p_revision_teacher_note,''),
    recitation_status=p_recitation_status,
    updated_by=auth.uid(), updated_at=now()
  where student_id=p_student_id and target_date=p_target_date
  returning id into v_id;
  if v_id is null then raise exception 'لم يتم العثور على واجب الطالب لهذا التاريخ؛ أضف الواجب أولاً'; end if;
  return jsonb_build_object('success',true,'id',v_id);
end;
$$;

create or replace function public.halaqa_admin_mark_attendance(
  p_student_id uuid,
  p_attendance_date date,
  p_attendance_status text,
  p_note text default ''
) returns jsonb
language plpgsql security definer
set search_path = public, auth
as $$
declare v_id uuid;
begin
  if not public.halaqa_is_site_admin() then raise exception 'غير مصرح لك بهذا الإجراء'; end if;
  if p_attendance_date is null then raise exception 'التاريخ مطلوب'; end if;
  if p_attendance_status not in ('حاضر','غائب','متأخر','بعذر') then raise exception 'حالة الحضور غير صحيحة'; end if;
  insert into public.halaqa_attendance(student_id,attendance_date,attendance_status,note,recorded_by)
  values(p_student_id,p_attendance_date,p_attendance_status,coalesce(p_note,''),auth.uid())
  on conflict(student_id,attendance_date) do update set
    attendance_status=excluded.attendance_status,
    note=excluded.note,
    recorded_by=auth.uid(), updated_at=now()
  returning id into v_id;
  return jsonb_build_object('success',true,'id',v_id);
end;
$$;

create or replace function public.halaqa_admin_get_day(p_date date)
returns jsonb language plpgsql stable security definer
set search_path = public, auth
as $$
declare v_result jsonb;
begin
  if not public.halaqa_is_site_admin() then raise exception 'غير مصرح لك بهذا الإجراء'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id',s.id,'student_name',s.name,
    'memorization',coalesce(a.memorization,''),'revision',coalesce(a.revision,''),
    'recitation_status',coalesce(a.recitation_status,'scheduled'),
    'memorization_rating',a.memorization_rating,'memorization_errors',coalesce(a.memorization_errors,0),
    'memorization_teacher_note',coalesce(a.memorization_teacher_note,''),
    'revision_rating',a.revision_rating,'revision_errors',coalesce(a.revision_errors,0),
    'revision_teacher_note',coalesce(a.revision_teacher_note,''),
    'attendance_status',att.attendance_status,'attendance_note',coalesce(att.note,'')
  ) order by s.name),'[]'::jsonb)
  into v_result
  from public.halaqa_students s
  left join public.halaqa_assignments a on a.student_id=s.id and a.target_date=p_date
  left join public.halaqa_attendance att on att.student_id=s.id and att.attendance_date=p_date
  where s.active=true;
  return v_result;
end;
$$;

create or replace function public.halaqa_student_history(p_code text,p_student_id uuid,p_pin text)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare v_student public.halaqa_students%rowtype; v_assignments jsonb; v_attendance jsonb;
begin
  select s.* into v_student from public.halaqa_students s
  join public.halaqa_classes c on c.id=s.halaqa_id
  where s.id=p_student_id and s.active=true and c.active=true
    and upper(c.code)=upper(trim(coalesce(p_code,'')));
  if not found or v_student.pin_hash <> extensions.crypt(coalesce(p_pin,''),v_student.pin_hash) then
    return jsonb_build_object('success',false,'message','تعذر التحقق من بيانات الطالب');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'date',a.target_date,'memorization',a.memorization,'revision',a.revision,'note',a.note,
    'recitation_status',a.recitation_status,
    'memorization_rating',a.memorization_rating,'memorization_errors',a.memorization_errors,
    'memorization_teacher_note',a.memorization_teacher_note,
    'revision_rating',a.revision_rating,'revision_errors',a.revision_errors,
    'revision_teacher_note',a.revision_teacher_note
  ) order by a.target_date desc),'[]'::jsonb)
  into v_assignments from public.halaqa_assignments a where a.student_id=v_student.id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'date',attendance_date,'status',attendance_status,'note',note
  ) order by attendance_date desc),'[]'::jsonb)
  into v_attendance from public.halaqa_attendance where student_id=v_student.id;
  return jsonb_build_object('success',true,'assignments',v_assignments,'attendance',v_attendance);
end;
$$;

revoke all on function public.halaqa_admin_save_evaluation(uuid,date,text,integer,text,text,integer,text,text) from public, anon;
revoke all on function public.halaqa_admin_mark_attendance(uuid,date,text,text) from public, anon;
revoke all on function public.halaqa_admin_get_day(date) from public, anon;
revoke all on function public.halaqa_student_history(text,uuid,text) from public;
grant execute on function public.halaqa_admin_save_evaluation(uuid,date,text,integer,text,text,integer,text,text) to authenticated;
grant execute on function public.halaqa_admin_mark_attendance(uuid,date,text,text) to authenticated;
grant execute on function public.halaqa_admin_get_day(date) to authenticated;
grant execute on function public.halaqa_student_history(text,uuid,text) to anon, authenticated;

-- نهاية الترقية
