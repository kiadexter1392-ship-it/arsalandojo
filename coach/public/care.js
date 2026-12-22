/* ============================================================
   ماژول حضور و غیاب کلاس‌ها و ارسال گزارش به مدیریت — پنل مربی
   ============================================================ */
(function (root) {
  'use strict';

  const { api, toast, esc, fa, avatar, renderJalaliPicker, bindJalaliPickers, svg } = UI;
  const J = root.Jalali;
  const isKarate = (v) => { const s = String(v || '').trim().toLowerCase(); return !!s && (s.includes('کاراته') || s.includes('karate')); };

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  async function render(box, { onDataChanged } = {}) {
    box.innerHTML = `
      <div class="card">
        <div class="card-head wrap">
          <div class="card-title">${svg('care', 18)} حضور و غیاب کلاس‌ها و ارسال به مدیریت</div>
          <span class="badge dark">گزارش پس از ثبت برای مدیریت ارسال می‌شود</span>
        </div>
        <div id="careBody"><div class="center" style="padding:36px"><span class="loader"></span></div></div>
      </div>`;

    await renderAttendanceTab(box.querySelector('#careBody'), onDataChanged);
  }

  async function renderAttendanceTab(target, onDataChanged) {
    let selectedDate = todayISO();
    let selectedClassId = '';
    let statusFilter = 'all';

    async function loadAndDraw() {
      const q = new URLSearchParams({ date: selectedDate });
      if (selectedClassId) q.set('class_id', selectedClassId);
      const d = await api('/api/attendance?' + q.toString());
      const allMembers = d.members || [];
      const classes = d.classes || [];
      const submissions = d.submissions || [];
      const jalaliLabel = J.formatJalali(new Date(selectedDate + 'T12:00:00'));

      const counts = {
        all: allMembers.length,
        present: allMembers.filter((m) => m.status === 'present').length,
        absent: allMembers.filter((m) => m.status === 'absent').length,
        excused: allMembers.filter((m) => m.status === 'excused').length,
        unmarked: allMembers.filter((m) => !m.status).length
      };
      const rows = allMembers.filter((m) => {
        if (statusFilter === 'all') return true;
        if (statusFilter === 'unmarked') return !m.status;
        return m.status === statusFilter;
      });

      target.innerHTML = `
        <div class="stack" style="gap:14px">
          <div class="row between wrap" style="gap:12px;align-items:flex-end">
            <div class="row wrap" style="gap:10px;align-items:flex-end">
              <div style="min-width:210px">
                <label class="tiny bold" style="display:block;margin-bottom:4px">تاریخ جلسه (شمسی):</label>
                ${renderJalaliPicker('att_date', selectedDate, { defaultToday: true })}
              </div>
              <div>
                <label class="tiny bold" style="display:block;margin-bottom:4px">کلاس:</label>
                <select id="attClassSel" style="min-width:170px">
                  <option value="">همه شاگردان رشته</option>
                  ${classes.map((c) => `<option value="${c.id}" ${String(selectedClassId) === String(c.id) ? 'selected' : ''}>${esc(c.title)} (${esc(c.discipline)})</option>`).join('')}
                </select>
              </div>
              <span class="badge dark">${esc(jalaliLabel)}</span>
            </div>
            <div class="row wrap" style="gap:8px">
              <button type="button" class="btn sm ghost" id="attMarkAllPresent">همه حاضر ✓</button>
              <button type="button" class="btn sm primary" id="attSaveAllBtn">ثبت و ارسال حضور و غیاب به مدیریت</button>
            </div>
          </div>

          <div class="chip-row wrap" role="group" aria-label="تفکیک وضعیت حضور و غیاب">
            <button type="button" class="chip ${statusFilter === 'all' ? 'active' : ''}" data-att-filter="all">همه (${fa(counts.all)})</button>
            <button type="button" class="chip ${statusFilter === 'present' ? 'active' : ''}" data-att-filter="present">حاضر (${fa(counts.present)})</button>
            <button type="button" class="chip ${statusFilter === 'absent' ? 'active' : ''}" data-att-filter="absent">غایب (${fa(counts.absent)})</button>
            <button type="button" class="chip ${statusFilter === 'excused' ? 'active' : ''}" data-att-filter="excused">موجه (${fa(counts.excused)})</button>
            <button type="button" class="chip ${statusFilter === 'unmarked' ? 'active' : ''}" data-att-filter="unmarked">ثبت‌نشده (${fa(counts.unmarked)})</button>
          </div>

          <div class="field" style="margin:0">
            <input type="text" id="attSessionNote" placeholder="یادداشت کلی جلسه برای ارسال همراه گزارش به مدیریت (اختیاری)...">
          </div>

          ${rows.length ? `
            <div class="table-wrap"><table class="data compact" id="attTable">
              <thead><tr>
                <th>شاگرد</th><th>${rows.some((m) => isKarate(m.discipline)) ? 'رشته / کمربند' : 'رشته'}</th><th>وضعیت جلسه</th><th>یادداشت</th><th>وضعیت پیگیری</th>
              </tr></thead>
              <tbody>
                ${rows.map((m) => `
                  <tr data-att-uid="${m.id}">
                    <td>
                      <div class="row" style="gap:8px">
                        ${avatar(m, 'sm')}
                        <div>
                          <div class="row wrap" style="gap:6px">
                            <span class="bold">${esc(m.full_name)}</span>
                            <span class="presence-pill ${m.is_online ? 'is-online' : 'is-offline'}" data-presence-uid="${m.id}"><span class="presence-dot" aria-hidden="true"></span><span class="presence-txt">${m.is_online ? 'آنلاین' : 'آفلاین'}</span></span>
                          </div>
                          <div class="tiny muted">@${esc(m.username)}</div>
                        </div>
                      </div>
                    </td>
                    <td>${esc(m.discipline || '—')}${isKarate(m.discipline) ? ` · <span class="tiny muted">${esc(m.belt || '—')}</span>` : ''}</td>
                    <td>
                      <div class="chip-row" role="group" aria-label="وضعیت حضور ${esc(m.full_name)}">
                        <button type="button" class="chip ${m.status === 'present' ? 'active' : ''}" data-att-set="present">حاضر</button>
                        <button type="button" class="chip ${m.status === 'absent' ? 'active' : ''}" data-att-set="absent">غایب</button>
                        <button type="button" class="chip ${m.status === 'excused' ? 'active' : ''}" data-att-set="excused">موجه</button>
                      </div>
                    </td>
                    <td><input type="text" class="att-note-inp" value="${esc(m.note || '')}" placeholder="توضیح کوتاه..." style="min-width:min(140px, 100%);width:100%"></td>
                    <td>
                      ${m.consecutive_absences >= 2 ? `
                        <div class="row wrap" style="gap:6px">
                          <span class="badge red">${fa(m.consecutive_absences)} غیبت متوالی</span>
                          <button type="button" class="btn sm ghost" data-remind-absence="${m.id}">یادآوری غیبت</button>
                        </div>` : `<span class="tiny muted">${m.consecutive_absences === 1 ? '۱ غیبت اخیر' : 'منظم'}</span>`}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table></div>` : `<div class="empty">${svg('care', 32)}<span>شاگردی در این وضعیت یافت نشد</span></div>`}

          ${submissions.length ? `
            <div class="card" style="background:var(--bg-2)">
              <div class="card-head"><div class="card-title">${svg('shield', 16)} گزارش‌های ارسال‌شده به مدیریت</div></div>
              ${submissions.slice(0, 6).map((s) => `
                <div class="list-item">
                  <div class="grow">
                    <div class="title">${esc(s.class_title || 'کلاس رشته')} — ${esc(J.formatJalali(s.session_date + 'T12:00:00'))}</div>
                    <div class="tiny muted">حاضر: ${fa(s.present_count)} · غایب: ${fa(s.absent_count)} · موجه: ${fa(s.excused_count)} · ارسال ${esc(J.formatDateTime(s.created_at))}</div>
                  </div>
                  <span class="badge green">ارسال به مدیریت ✓</span>
                </div>`).join('')}
            </div>` : ''}
        </div>`;

      bindJalaliPickers(target);
      const hiddenDate = target.querySelector('input[name="att_date"]');
      if (hiddenDate) {
        hiddenDate.addEventListener('change', () => {
          if (!hiddenDate.value) return;
          selectedDate = hiddenDate.value;
          loadAndDraw();
        });
      }
      target.querySelector('#attClassSel')?.addEventListener('change', (e) => {
        selectedClassId = e.target.value;
        loadAndDraw();
      });
      target.querySelectorAll('[data-att-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          statusFilter = btn.dataset.attFilter;
          loadAndDraw();
        });
      });

      target.querySelectorAll('[data-att-set]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const row = btn.closest('tr');
          row.dataset.selectedStatus = btn.dataset.attSet;
          row.querySelectorAll('[data-att-set]').forEach((c) => c.classList.toggle('active', c === btn));
        });
      });

      target.querySelector('#attMarkAllPresent')?.addEventListener('click', () => {
        target.querySelectorAll('#attTable tbody tr').forEach((row) => {
          row.dataset.selectedStatus = 'present';
          row.querySelectorAll('[data-att-set]').forEach((c) => c.classList.toggle('active', c.dataset.attSet === 'present'));
        });
      });

      target.querySelector('#attSaveAllBtn')?.addEventListener('click', async () => {
        const entries = [];
        target.querySelectorAll('#attTable tbody tr').forEach((row) => {
          const activeChip = row.querySelector('[data-att-set].active');
          const status = row.dataset.selectedStatus || (activeChip ? activeChip.dataset.attSet : null);
          if (!status) return;
          const note = row.querySelector('.att-note-inp')?.value || '';
          entries.push({ user_id: Number(row.dataset.attUid), status, note });
        });
        if (!entries.length) {
          toast('حداقل وضعیت یک شاگرد را انتخاب کنید', 'warn');
          return;
        }
        const btn = target.querySelector('#attSaveAllBtn');
        btn.disabled = true;
        try {
          const sessionNote = target.querySelector('#attSessionNote')?.value || '';
          const r = await api('/api/attendance', {
            method: 'POST',
            body: {
              session_date: selectedDate,
              class_id: selectedClassId ? Number(selectedClassId) : null,
              note: sessionNote,
              entries
            }
          });
          toast(`حضور و غیاب ${fa(r.saved)} شاگرد ثبت و برای مدیریت ارسال شد ✓`, 'ok');
          if (onDataChanged) await onDataChanged();
          await loadAndDraw();
        } catch (err) {
          toast(err.message, 'warn');
          btn.disabled = false;
        }
      });

      target.querySelectorAll('[data-remind-absence]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await api(`/api/members/${btn.dataset.remindAbsence}/remind`, { method: 'POST', body: { kind: 'absence' } });
            toast('پیام پیگیری غیبت برای شاگرد ارسال شد ✓', 'ok');
          } catch (err) {
            toast(err.message, 'warn');
            btn.disabled = false;
          }
        });
      });
    }

    await loadAndDraw();
  }

  root.CoachCare = { render };
}(window));
