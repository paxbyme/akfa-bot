const el = id => document.getElementById(id);
for (const button of document.querySelectorAll('.password-control .reveal')) {
  const field = el(button.getAttribute('aria-controls'));
  const label = field.labels[0].textContent;
  function showPassword(visible) {
    field.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Yashirish' : 'Ko‘rsatish';
    button.setAttribute('aria-label', label + ': ' + button.textContent);
  }
  button.onclick = () => showPassword(field.type === 'password');
  field.form.addEventListener('reset', () => showPassword(false));
}
const key = 'hisobcha.v1.browser';
const now = new Date();
const today = new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
el('date').value = el('end').value = el('filter').value = today;
const money = number => new Intl.NumberFormat('uz-UZ').format(number) + ' so‘m';
let rows = [];
function records() { return rows; }
let rosterRequest = 0;
let selectedStaff = '';
el('attendanceDay').value = today;
let meterContext=null, meterFrame=0, recordedDuration="", chatAccount="";
let chatSession=0, messageRequest=0, teamRequest=0, recorder=null, voice=null;
const sections = {teams:'Jamoalar',chat:'Hisobot chati',overview:'Umumiy ko‘rinish', entries:'Yozuvlar', reports:'Hisobotlar', settings:'Hisobim', attendance:'Davomat'};
function navigate() {
  const hash = location.hash.slice(1);
  const active = Object.hasOwn(sections,hash) ? hash : 'overview';
  for (const [id,title] of Object.entries(sections)) {
    el(id).hidden = id !== active;
    const link = document.querySelector('nav a[href="#'+id+'"]');
    if (id === active) {
      link.setAttribute('aria-current','page');
      el('title').textContent = title;
    } else link.removeAttribute('aria-current');
  }
  el('openStaff').hidden = active !== 'attendance';
  el('openEntry').hidden = active === 'attendance';
  if(active !== 'attendance' && el('staffDialog').open) el('staffDialog').close();
  document.querySelector('.controls').hidden = ['attendance','settings','teams','chat'].includes(active);
  chatSession++;
  resetVoice();
  if (!el('ledger').hidden && active==='teams') loadTeams();
  if (!el('ledger').hidden && active==='chat') openThreads();
  if (active === 'attendance' && !el('ledger').hidden) loadRoster();
  document.querySelector('.summary').hidden = !['overview','reports'].includes(active);
}
window.addEventListener('hashchange',navigate);
navigate();
el('openEntry').onclick = () => {
  el('entryStatus').textContent='';
  el('composer').showModal();
  el('amount').focus();
};
el('openStaff').onclick = () => {
  el('staffError').textContent = '';
  el('staffDialog').showModal();
  el('staffForm').elements.name.focus();
};
el('closeStaff').onclick = () => el('staffDialog').close();
el('closeEntry').onclick = () => el('composer').close();
let reminderAccount = '';
let reminderVersion = 0;
function locked() {
  reminderAccount = '';
  reminderVersion++;
  el('payAlerts').hidden = true;
  el('payList').replaceChildren();
  el('composer').close();
  chatSession++; teamRequest++; resetVoice(); el('sendMessage').reset();updateComposer(); el('messages').replaceChildren(); el('teamList').replaceChildren();
  rosterRequest++;
  el('roster').replaceChildren();
  el('advanceForm').hidden = true;
  el('salaryForm').hidden = true;
  el('markForm').hidden = true;
  el('staffForm').reset();
  el('attendanceStatus').textContent = '';
  rows = [];
  el('ledger').hidden = true;
  el('auth').hidden = false;
  el('manage').hidden = true;
  el('entry').reset();
  el('newAdmin').reset();
  el('passwordForm').reset();
  el('passwordStatus').textContent='';
  el('passwordPanel').open=false;
  el('date').value = today;
  setCategories();
  render();
}
async function api(action, body={}) {
  const multipart = body instanceof FormData;
  const res = await fetch('/api/'+action, {
    method:'POST',
    headers:multipart ? {} : {'Content-Type':'application/json'},
    body:multipart ? body : JSON.stringify(body)
  });
  if (res.status === 401 && action !== 'login') locked();
  const contentType = res.headers.get('Content-Type') || '';
  if (!res.redirected && contentType.toLowerCase().includes('application/json')) {
    const data = await res.json().catch(() => null);
    if (data && typeof data === 'object') {
      if (res.ok) return data;
      throw new Error(data.error || 'So‘rov bajarilmadi ('+res.status+').');
    }
  }
  if (res.redirected || [401,403].includes(res.status)) {
    throw new Error('Saytga kirish uchun sahifani yangilang va qayta kiring.');
  }
  if (res.status === 413) throw new Error('Fayl juda katta. 10 MB gacha fayl tanlang.');
  throw new Error('Serverdan kutilgan javob kelmadi ('+res.status+'). Birozdan so‘ng qayta urining.');
}
async function refresh() {
  const data = await api('state');
  rows = data.rows;
  chatAccount = data.phone;
  reminderAccount = data.phone;
  updatePayAlerts();
  el('auth').hidden = true;
  el('ledger').hidden = false;
  el('manage').hidden = data.role !== 'super';
  el('account').textContent = data.phone + ' · ' + (data.role === 'super'?'Super admin':'Admin');
  let old = [];
  try {old = JSON.parse(localStorage.getItem(key) || '[]');} catch {}
  el('migrate').hidden = !old.length;
  navigate();
  render();
}
function accountForm(id, action, status, success) {
  el(id).onsubmit = async event => {
    event.preventDefault();
    const button=el(id).querySelector('button[type=submit]');
    button.disabled=true;
    try {
      await api(action,Object.fromEntries(new FormData(el(id))));
      el(id).reset();
      el(status).textContent = '';
      await success();
    } catch (err) {el(status).textContent=err.message;}
    finally {button.disabled=false;}
  };
}
el('passwordForm').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const {currentPassword,newPassword,confirmPassword} = Object.fromEntries(new FormData(form));
  const status = el('passwordStatus');
  if (newPassword !== confirmPassword) {
    status.textContent = 'Yangi parollar mos kelmadi.';
    form.elements.confirmPassword.focus();
    return;
  }
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  try {
    await api('password',{currentPassword,newPassword});
    form.reset();
    status.textContent = 'Parol o‘zgartirildi.';
  } catch(err) {status.textContent = err.message;}
  finally {button.disabled=false;}
};
accountForm('login','login','loginStatus',refresh);
accountForm('newAdmin','admin','adminStatus',()=>{el('adminStatus').textContent='Admin yaratildi.';});
el('logout').onclick = async () => {
  try {await api('logout'); location.reload();} catch(err){el('status').textContent=err.message;}
};
el('migrate').onclick = async () => {
  if(!confirm('Shu qurilmadagi avvalgi yozuvlarni ochiq hisobga ko‘chirasizmi?')) return;
  try {
    for(const row of JSON.parse(localStorage.getItem(key)||'[]')) await api('add',{...row,kind:row.kind||'expense'});
    localStorage.removeItem(key);
    await refresh();
  } catch(err){el('status').textContent=err.message;}
};
function formatAmount(event) {
  const amountInput = event.currentTarget;
  const raw=amountInput.value;
  const position=raw.slice(0,amountInput.selectionStart).replace(/[^0-9]/g,'').length;
  const digits=raw.replace(/[^0-9]/g,'').slice(0,12);
  const formatted=digits.replace(/\B(?=(\d{3})+(?!\d))/g,' ');
  amountInput.value=formatted;
  let caret=0, seen=0;
  while(caret<formatted.length && seen<position) {if(formatted[caret++]!==' ') seen++;}
  amountInput.setSelectionRange(caret,caret);
  amountInput.setCustomValidity(digits && Number(digits)===0?'Musbat summa kiriting':'');
}
for (const id of ['amount','staffSalary','editSalary','advanceAmount']) el(id).oninput = formatAmount;
const categories = {
  expense: ['Oziq-ovqat','Transport','Uy-ro‘zg‘or','Sog‘liq','Ta’lim','Boshqa'],
  income: ['Maosh','Savdo','Xizmat','Sovg‘a','Boshqa']
};
function setCategories() {
  el('category').replaceChildren(...categories[el('kind').value].map(name => new Option(name, name)));
}
el('kind').onchange = setCategories;
setCategories();
function report() {
  let first = el('filter').value;
  let last = first;
  const mode = el('period').value;
  if (mode === 'all') {
    first = last = records()[0]?.date || today;
    for (const row of records()) {
      if (row.date < first) first = row.date;
      if (row.date > last) last = row.date;
    }
  }
  if (!first) return null;
  const d = new Date(first + 'T12:00:00Z');
  const iso = () => d.toISOString().slice(0,10);
  if (mode === 'week') {
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay()+6)%7);
    first = iso();
    d.setUTCDate(d.getUTCDate()+6);
    last = iso();
  } else if (mode === 'month') {
    d.setUTCDate(1);
    first = iso();
    d.setUTCMonth(d.getUTCMonth()+1,0);
    last = iso();
  } else if (mode === 'range') last = el('end').value;
  if (!last || first > last) return null;
  const rows = records().filter(row => row.date >= first && row.date <= last)
    .reverse().sort((a,b) => b.date.localeCompare(a.date));
  const days = new Map();
  let income = 0, expense = 0;
  for (const row of rows) {
    const day = days.get(row.date) || {income:0, expense:0};
    if (row.kind === 'income') { income += row.amount; day.income += row.amount; }
    else { expense += row.amount; day.expense += row.amount; }
    days.set(row.date, day);
  }
  return {first,last,rows,days,income,expense};
}
function render() {
  const range = el('period').value === 'range';
  el('filter').closest('label').hidden = el('period').value === 'all';
  el('endLabel').hidden = !range;
  el('dateLabel').textContent = range ? 'Boshlanish sanasi' : 'Sana';
  el('end').min = el('filter').value;
  const data = report();
  el('pdf').disabled = el('csv').disabled = !data;
  el('rangeText').textContent = data ? data.first + ' — ' + data.last : 'Sanalar oralig‘ini tekshiring';
  for (const field of ['income','expense','balance']) {
    el(field).textContent = data ? money(field === 'balance' ? data.income-data.expense : data[field]) : '—';
  }
  const rows = data?.rows || [];
  renderRows(el('recent'),rows.slice(0,4),false);
  renderRows(el('list'),rows,true);
  el('daily').replaceChildren();
  if (data) {
    for (const line of dailyTable(data).slice(1)) {
      const tr = document.createElement('tr');
      for (const value of line) {
        const td = document.createElement('td');
        td.textContent = typeof value === 'number' ? money(value) : value;
        tr.append(td);
      }
      el('daily').append(tr);
    }
  }
}
function renderRows(list,rows,editable) {
  list.replaceChildren();
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'row';
    const label = document.createElement('span');
    label.textContent = row.note || row.category;
    const category = document.createElement('small');
    category.textContent = [row.date, row.kind === 'income' ? 'Daromad' : 'Xarajat', row.note && row.category].filter(Boolean).join(' · ');
    label.append(category);
    const value = document.createElement('strong');
    value.className = row.kind === 'income' ? 'income' : 'expense';
    value.textContent = (row.kind === 'income' ? '+' : '−') + money(row.amount);
    const remove = document.createElement('button');
    remove.textContent = '×';
    remove.setAttribute('aria-label', label.textContent + ' xarajatini o‘chirish');
    remove.onclick = () => {
      if (confirm('Yozuv o‘chirilsinmi?')) change('remove', {id:row.id}, 'Yozuv o‘chirildi.');
    };
    item.append(label,value);
    if (editable && row.canRemove) item.append(remove);
    list.append(item);
  }
  if (!rows.length) list.textContent = 'Bu davr uchun yozuv yo‘q.';
}
async function change(action, body, message) {
  try {
    rows = (await api(action,body)).rows;
    render();
    el('status').textContent = message;
    return true;
  } catch(err) {el('status').textContent=err.message; return false;}
}
el('entry').onsubmit = async event => {
  event.preventDefault();
  const row = {id:crypto.randomUUID(), kind:el('kind').value, date:el('date').value, amount:Number(el('amount').value.replaceAll(' ','')), category:el('category').value, note:el('note').value.trim()};
  const selected = report();
  if (el('period').value !== 'all' && (!selected || row.date < selected.first || row.date > selected.last)) {
    el('period').value = 'day';
    el('filter').value = row.date;
  }
  const submit=el('entry').querySelector('button');
  submit.disabled=true;
  const saved=await change('add',row,'Yozuv saqlandi.');
  submit.disabled=false;
  if (saved) {
    el('amount').value = el('note').value = '';
    el('composer').close();
  } else el('entryStatus').textContent=el('status').textContent;
};
el('filter').onchange = () => { if (!el('filter').value) el('filter').value = today; render(); };
el('period').onchange = el('end').onchange = render;
refresh().catch(err => {el('loginStatus').textContent=err.message;});
try { render(); } catch { el('status').textContent = 'Saqlangan yozuvlarni o‘qib bo‘lmadi.'; }

function dailyTable(data) {
  const table = [['Sana','Daromad','Xarajat','Qoldiq']];
  for (const [date, day] of [...data.days].reverse()) {
    table.push([date, day.income, day.expense, day.income-day.expense]);
  }
  table.push(['Jami', data.income, data.expense, data.income-data.expense]);
  return table;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
el('csv').onclick = () => {
  const data = report();
  if (!data) return;
  const table = [['Hisobcha',data.first,data.last], ...dailyTable(data), [],
    ['Sana','Turi','Toifa','Izoh','Summa (UZS)']];
  for (const row of data.rows) table.push([row.date, row.kind === 'income' ? 'Daromad' : 'Xarajat',row.category,row.note,row.amount]);
  function cell(value) {
    if (typeof value === 'number') return String(value);
    let s = String(value || '');
    if (/^\s*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"','""') + '"';
  }
  const csv = table.map(row => row.map(cell).join(',')).join('\r\n');
  download(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}), 'Hisobcha_'+data.first+'_'+data.last+'.csv');
};

// The report uses only ASCII dates, numeric amounts and fixed column headings.
// With ASCII streams each string offset equals the byte offset required by PDF.
function pdfReport(data) {
  const objects = ['', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
  const pages = [];
  const table = dailyTable(data);
  const header = table.shift();
  const line = row => String(row[0]).padEnd(12) + row.slice(1).map(n => String(n).padStart(17)).join('');
  for (let i=0; i<table.length; i+=42) {
    const lines = ['Hisobcha | Moliyaviy hisobot',data.first+' - '+data.last+'   UZS','',line(header),'',...table.slice(i,i+42).map(line)];
    const stream = 'BT /F1 11 Tf 40 790 Td 16 TL\n' + lines.map(t => '('+t+") Tj T*").join('\n') + '\nET\n';
    const content = objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    pages.push(objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+content+' 0 R >>'));
  }
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = '<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(id => id+' 0 R').join(' ')+'] >>';
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((obj,i) => {
    offsets.push(String(pdf.length).padStart(10,'0')+' 00000 n ');
    pdf += (i+1)+' 0 obj\n'+obj+'\nendobj\n';
  });
  const start = pdf.length;
  pdf += 'xref\n0 '+offsets.length+'\n'+offsets.join('\n')+'\ntrailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';
  return new Blob([pdf],{type:'application/pdf'});
}
el('pdf').onclick = () => {
  const data = report();
  if (data) download(pdfReport(data),'Hisobcha_'+data.first+'_'+data.last+'.pdf');
};

function setArrivalField() {
  const present = el('markState').value === 'present';
  el('arrivalLabel').hidden = !present;
  el('arrival').required = present;
  el('arrival').disabled = !present;
}
async function loadRoster() {
  const day = el('attendanceDay').value;
  const request = ++rosterRequest;
  el('advanceForm').hidden = true;
  el('salaryForm').hidden = true;
  el('markForm').hidden = true;
  el('roster').replaceChildren();
  el('rosterCount').textContent = '';
  if (!day) return;
  try {
    const {staff} = await api('attendance',{day});
    if (request !== rosterRequest) return;
    const present = staff.filter(worker => worker.status === 'present').length;
    el('rosterCount').textContent = staff.length + ' nafar ishchi · ' + present + ' nafar kelgan';
    for (const worker of staff) {
      const row = document.createElement('div');
      row.className = 'staff-card';
      const heading = document.createElement('div');
      heading.className = 'staff-heading';
      const name = document.createElement('strong');
      name.textContent = worker.name;
      const state = document.createElement('small');
      state.dataset.state = worker.status;
      state.textContent = worker.status === 'present' ? 'Keldi · '+worker.arrival :
        worker.status === 'absent' ? 'Kelmadi' : 'Belgilanmagan';
      heading.append(name,state);
      const payroll = document.createElement('dl');
      const remaining = worker.monthSalary - worker.paid;
      const figures = [['Oylik maosh',worker.salary]];
      if (worker.monthSalary != null) {
        figures.push(['Avans · '+day.slice(0,7),worker.paid],['Qoldiq',remaining]);
      }
      for (const [title,amount] of figures) {
        const term = document.createElement('dt');
        const value = document.createElement('dd');
        term.textContent = title;
        value.textContent = amount == null ? 'Belgilanmagan' : money(amount);
        payroll.append(term,value);
      }
      if (worker.payday) {
        const title = document.createElement('dt');
        title.textContent = 'To‘lov sanasi';
        const value = document.createElement('dd');
        value.textContent = dueDate(day,worker.payday);
        payroll.append(title,value);
      }
      row.append(heading,payroll);
      const button = document.createElement('button');
      button.textContent = worker.status ? 'O‘zgartirish' : 'Belgilash';
      button.onclick = () => {
        el('salaryForm').hidden = true;
        el('advanceForm').hidden = true;
        selectedStaff = worker.id;
        el('workerName').textContent = worker.name+' · '+day;
        el('markState').value = worker.status || 'present';
        el('arrival').value = worker.arrival || '';
        setArrivalField();
        el('markForm').hidden = false;
        el('markState').focus();
      };
      if (worker.canMark) {
        const actions = document.createElement('div');
        actions.className = 'staff-actions';
        row.append(actions);
        const edit = document.createElement('button');
        edit.textContent = worker.salary == null ? 'Oylik belgilash' : 'Oylikni o‘zgartirish';
        edit.onclick = () => {
          el('markForm').hidden = true;
          el('advanceForm').hidden = true;
          el('salaryForm').dataset.id = worker.id;
          el('salaryName').textContent = worker.name;
          el('editPayday').value = worker.payday ?? '';
          el('editSalary').value = worker.salary == null ? '' : String(worker.salary);
          el('editSalary').dispatchEvent(new Event('input'));
          el('salaryForm').hidden = false;
          el('editSalary').focus();
        };
        actions.append(button,edit);
        if (remaining > 0) {
          const advance = document.createElement('button');
          advance.textContent = 'Avans berish';
          advance.onclick = () => {
            const form = el('advanceForm');
            el('salaryForm').hidden = el('markForm').hidden = true;
            form.reset();
            form.dataset.id = crypto.randomUUID();
            form.dataset.staffId = worker.id;
            form.dataset.day = day;
            el('advanceAmount').setCustomValidity('');
            el('advanceName').textContent = worker.name+' · Avans';
            el('advanceLimit').textContent = day+' · Berish mumkin: '+money(remaining);
            form.hidden = false;
            el('advanceAmount').focus();
          };
          actions.append(advance);
        }
      }
      el('roster').append(row);
    }
    if (!staff.length) el('roster').textContent = 'Ro‘yxatga birinchi ishchini qo‘shing.';
  } catch(err) {
    if (request === rosterRequest) el('attendanceStatus').textContent = err.message;
  }
}
el('attendanceDay').onchange = () => {
  el('attendanceStatus').textContent = '';
  loadRoster();
};
el('markState').onchange = setArrivalField;
el('cancelMark').onclick = () => {el('markForm').hidden=true;};
function attendanceForm(formId,save,message) {
  const form = el(formId);
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await save();
      el('attendanceStatus').textContent = message;
      await loadRoster();
      updatePayAlerts();
    } catch(err) {el(formId === 'staffForm' ? 'staffError' : 'attendanceStatus').textContent = err.message;}
    finally {button.disabled=false;}
  };
}
attendanceForm('staffForm',async () => {
  const form = el('staffForm');
  await api('staff',{id:crypto.randomUUID(),name:form.elements.name.value,payday:Number(el('staffPayday').value)||null,salary:Number(el('staffSalary').value.replaceAll(' ','')) || null});
  form.reset();
  el('staffDialog').close();
},'Ishchi qo‘shildi.');
attendanceForm('markForm',() => api('mark',{
  id:selectedStaff,day:el('attendanceDay').value,status:el('markState').value,arrival:el('arrival').value
}),'Davomat saqlandi.');

el('cancelSalary').onclick = () => {el('salaryForm').hidden=true;};
attendanceForm('salaryForm',() => api('salary',{
  id:el('salaryForm').dataset.id,payday:Number(el('editPayday').value)||null,salary:Number(el('editSalary').value.replaceAll(' ',''))
}),'Oylik maosh saqlandi.');

el('cancelAdvance').onclick = () => {el('advanceForm').hidden=true;};
attendanceForm('advanceForm',async () => {
  const {id,staffId,day} = el('advanceForm').dataset;
  await api('advance',{id,staffId,day,amount:Number(el('advanceAmount').value.replaceAll(' ',''))});
  rows = (await api('state')).rows;
  render();
},'Avans saqlandi va xarajatlarga qo‘shildi.');

function dueDate(day,payday) {
  const date = new Date(day+'T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+1,0);
  date.setUTCDate(Math.min(payday,date.getUTCDate()));
  return date.toISOString().slice(0,10);
}
async function updatePayAlerts() {
  if (!reminderAccount) return;
  const version = ++reminderVersion;
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset()*60000);
  const day = local.toISOString().slice(0,10);
  local.setUTCDate(local.getUTCDate()+1);
  const tomorrow = local.toISOString().slice(0,10);
  try {
    const dates = day.slice(0,7) === tomorrow.slice(0,7) ? [day] : [day,tomorrow];
    const rosters = await Promise.all(dates.map(day => api('attendance',{day})));
    if (version !== reminderVersion) return;
    const lines = [];
    for (const [i,{staff}] of rosters.entries()) {
      for (const worker of staff) {
        if (!worker.payday || worker.monthSalary <= worker.paid) continue;
        const due = dueDate(dates[i],worker.payday);
        if (due !== day && due !== tomorrow) continue;
        const text = (due === day ? 'Bugun' : 'Ertaga')+' · '+worker.name+' · '+due+' · '+money(worker.monthSalary-worker.paid);
        const line = document.createElement('p');
        line.textContent = text;
        lines.push(line);
        if ('Notification' in window && Notification.permission === 'granted') {
          const key = ['hisobcha.pay',reminderAccount,worker.id,due,day].join('.');
          try {
            if (!localStorage.getItem(key)) {
              new Notification('Oylik to‘lash eslatmasi',{body:text,tag:key});
              localStorage.setItem(key,'1');
            }
          } catch { /* In-app reminders also work without system notifications. */ }
        }
      }
    }
    el('payList').replaceChildren(...lines);
    el('payAlerts').hidden = !lines.length;
  } catch { /* Retry on focus and on the next timer tick. */ }
}
if ('Notification' in window && window.isSecureContext) {
  const button = el('enablePayAlerts');
  button.hidden = Notification.permission !== 'default';
  button.onclick = async () => {
    try {
      const permission = await Notification.requestPermission();
      button.hidden = permission !== 'default';
      el('payPermission').textContent = permission === 'granted' ? 'Brauzer bildirishnomalari yoqildi.' : 'Eslatmalar sayt ichida ko‘rinadi.';
      await updatePayAlerts();
    } catch {el('payPermission').textContent = 'Eslatmalar sayt ichida ko‘rinadi.';}
  };
}
window.addEventListener('focus',updatePayAlerts);
setInterval(updatePayAlerts,60000);

function node(tag,text) {
  const element=document.createElement(tag);
  element.textContent=text;
  return element;
}
async function teamAction(data) {
  try {await api('team',data); await loadTeams(); return true;}
  catch(error){el('teamStatus').textContent=error.message; return false;}
}
el('createTeam').onsubmit=async event=>{
  event.preventDefault();
  const field=el('createTeam').elements.name, button=el('createTeam').querySelector('button');
  button.disabled=true;
  if(await teamAction({action:'create',name:field.value})) field.value='';
  button.disabled=false;
};
async function loadTeams() {
  const version=++teamRequest;
  try {
    const {teams,staff}=await api('teams');
    if(version!==teamRequest)return;
    el('teamList').replaceChildren(); el('teamStatus').textContent=teams.length?'':'Hozircha jamoa yo‘q.';
    for(const team of teams){
      const card=node('article','');
      card.append(node('h3',team.name),node('small',team.owner));
      function button(label,click,parent=card){
        const control=node('button',label); control.onclick=click; parent.append(control);
      }
      button('Nomini o‘zgartirish',()=>{const name=prompt('Jamoa nomi',team.name); if(name?.trim())teamAction({id:team.id,action:'rename',name});});
      button('Jamoani o‘chirish',()=>{if(confirm(team.name+' jamoasi o‘chirilsinmi? Ishchilar ro‘yxatda qoladi.'))teamAction({id:team.id,action:'delete'});});
      for(const person of staff.filter(s=>s.team===team.id)){
        const row=node('div',person.name);
        button('Chiqarish',()=>teamAction({id:team.id,action:'remove',staffId:person.id}),row);card.append(row);
      }
      const available=staff.filter(s=>!s.team && s.owner===team.owner);
      if(available.length){
        const select=document.createElement('select');select.setAttribute('aria-label','Ishchini tanlang');
        for(const s of available)select.add(new Option(s.name,s.id));
        card.append(select);button('A’zo qo‘shish',()=>teamAction({id:team.id,action:'add',staffId:select.value}));
      }
      el('teamList').append(card);
    }
  }catch(error){el('teamStatus').textContent=error.message;}
}
function updateComposer(){
  const file=el('attachment').files[0], recording=Boolean(recorder);
  const ready=Boolean(voice || file || el('messageText').value.trim());
  el('chatSend').hidden=recording || !ready;
  el('recordVoice').hidden=!recording && ready;
  el('attachButton').disabled=recording;
  el('messageText').readOnly=recording;
  el('draftInfo').hidden=!recording && !voice && !file;
  el('sendMessage').classList.toggle('recording',recording);
  const label=recording?'Yozishni tugatish':'Ovoz yozish';
  el('recordVoice').title=label;
  el('recordVoice').setAttribute('aria-label',label);
  el('voiceState').textContent=recording?'Ovoz yozilmoqda':voice?'Ovozli xabar tayyor':file?.name||'';
  el('recordTime').textContent=recording?'0:00':voice?recordedDuration:'';
  el('volume').hidden=!recording || !meterContext;
}
function stopMeter(){
  cancelAnimationFrame(meterFrame);
  if(meterContext){meterContext.close().catch(()=>{});meterContext=null;}
}
function startMeter(stream){
  let analyser, samples;
  try{
    meterContext=new AudioContext();
    analyser=meterContext.createAnalyser();
    meterContext.createMediaStreamSource(stream).connect(analyser);
    samples=new Uint8Array(analyser.fftSize);
    meterContext.resume().catch(()=>{});
  }catch{stopMeter();}
  updateComposer();
  const start=performance.now();
  function tick(){
    const secs=Math.floor((performance.now()-start)/1000);
    recordedDuration=Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
    el('recordTime').textContent=recordedDuration;
    if(analyser && samples){
      analyser.getByteTimeDomainData(samples);
      let peak=0;
      for(const sample of samples)peak=Math.max(peak,Math.abs(sample-128));
      el('volume').value=Math.min(1,peak/64);
    }
    meterFrame=requestAnimationFrame(tick);
  }
  tick();
}
function resetVoice(){
  stopMeter();
  if(recorder){recorder.onstop=null;if(recorder.state!=='inactive')recorder.stop();recorder.stream.getTracks().forEach(t=>t.stop());recorder=null;}
  voice=null;recordedDuration='';updateComposer();
}
async function openThreads(){
  const generation=chatSession;
  el('thread').replaceChildren();el('messages').replaceChildren();el('sendMessage').reset();updateComposer();el('chatStatus').textContent='';
  el('chatDay').value ||= today;
  try{
    const {admins,superUser}=await api('threads');
    if(generation!==chatSession)return;
    for(const admin of admins)el('thread').add(new Option(superUser?admin:'Super admin',admin));
    el('sendMessage').hidden=!admins.length;
    if(admins.length)await loadMessages();else el('chatStatus').textContent='Suhbat boshlash uchun admin qo‘shing.';
  }catch(error){el('chatStatus').textContent=error.message;}
}
async function loadMessages(){
  const version=++messageRequest, generation=chatSession;
  const admin=el('thread').value,day=el('chatDay').value;
  if(!admin || !day)return;
  try{
    const {messages}=await api('messages',{admin,day});
    if(version!==messageRequest || generation!==chatSession)return;
    const box=el('messages');
    if(box.dataset.view===JSON.stringify([admin,day,messages.length,messages.at(-1)?.id]) && box.childElementCount)return;
    const follow=!box.childElementCount || box.scrollHeight-box.clientHeight-box.scrollTop<64;
    box.replaceChildren();box.dataset.view=JSON.stringify([admin,day,messages.length,messages.at(-1)?.id]);
    if(!messages.length)box.append(node('p','Bu sana uchun xabar yo‘q.'));
    for(const msg of messages){
      const card=node('article','');card.classList.toggle('mine',msg.sender===chatAccount);
      if(msg.text)card.append(node('p',msg.text));
      if(msg.filename){
        const url='/api/attachment/'+msg.id;
        if(/^image\/(jpeg|png|webp|gif)$/.test(msg.mime)){const img=document.createElement('img');img.src=url;img.alt=msg.filename;card.append(img);}
        if(/^audio\//.test(msg.mime)){const audio=document.createElement('audio');audio.src=url;audio.controls=true;audio.preload='none';card.append(audio);}
        const link=node('a',msg.filename);link.href=url;link.download=msg.filename;card.append(link);
      }
      card.append(node('time',new Date(msg.sent*1000).toLocaleTimeString('uz-UZ',{hour:'2-digit',minute:'2-digit'})));
      box.append(card);
    }
    if(follow)box.scrollTop=box.scrollHeight;
  }catch(error){if(generation===chatSession)el('chatStatus').textContent=error.message;}
}
function changeThread(){chatSession++;messageRequest++;resetVoice();el('sendMessage').reset();updateComposer();el('messages').replaceChildren();el('chatStatus').textContent='';loadMessages();}
el('thread').onchange=el('chatDay').onchange=changeThread;
setInterval(()=>{if(!document.hidden && !el('ledger').hidden && !el('chat').hidden)loadMessages();},8000);
el('attachButton').onclick=()=>el('attachment').click();
el('discardDraft').onclick=()=>{el('attachment').value='';resetVoice();};
el('messageText').oninput=updateComposer;
el('attachment').onchange=resetVoice;
el('recordVoice').onclick=async()=>{
  if(recorder){if(recorder.state==='recording')recorder.stop();return;}
  const generation=chatSession;
  let stream;
  const button=el('recordVoice');button.disabled=true;
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(generation!==chatSession){stream.getTracks().forEach(t=>t.stop());return;}
    recorder=new MediaRecorder(stream);const parts=[], current=recorder;
    current.ondataavailable=e=>parts.push(e.data);
    current.onstop=()=>{
      stream.getTracks().forEach(t=>t.stop());recorder=null;
      const mime=current.mimeType.split(';')[0];voice=new File(parts,'ovoz.'+(mime.includes('mp4')?'m4a':mime.split('/')[1]),{type:mime});
      stopMeter();el('attachment').value='';updateComposer();
    };
    recorder.start();el('chatStatus').textContent='';startMeter(stream);
  }catch{stream?.getTracks().forEach(t=>t.stop());recorder=null;stopMeter();updateComposer();el('chatStatus').textContent='Mikrofonni ochib bo‘lmadi. Ruxsatni tekshiring yoki audio fayl tanlang.';}
  finally{button.disabled=false;}
};
el('sendMessage').onsubmit=async event=>{
  event.preventDefault();const form=event.currentTarget, button=form.querySelector('[type=submit]');
  const generation=chatSession, file=voice||el('attachment').files[0];
  const text=el('messageText').value.trim();
  if(recorder || (!text && !file) || file?.size>10*1024*1024){el('chatStatus').textContent='Yozishni tugating va matn yoki 10 MB gacha fayl tanlang.';return;}
  const data=new FormData();data.set('admin',el('thread').value);data.set('day',el('chatDay').value);data.set('text',text);if(file)data.set('file',file);
  button.disabled=true;
  try{
    await api('send',data);
    if(generation===chatSession){form.reset();resetVoice();el('chatStatus').textContent='Yuborildi.';await loadMessages();}
  }catch(error){el('chatStatus').textContent=error.message||'Xabar yuborilmadi.';}
  finally{button.disabled=false;}
};
