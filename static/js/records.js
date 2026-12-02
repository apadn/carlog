'use strict';
/* ==========================================================================
   车库管家 · 养护与记录（保养 / 零部件 / 固定支出 / 里程 / 提醒）
   ========================================================================== */

/* ---------------- maintenance ---------------- */
VIEWS.maintenance = async function viewMaintenance() {
  const mf = S.maint;
  const mqs = new URLSearchParams({ q: mf.q, start: mf.start, end: mf.end }).toString();
  const results = await Promise.all([
    api(`/vehicles/${S.vid}/plans`),
    api(`/vehicles/${S.vid}/maintenance?` + mqs),
  ]);
  const plans = results[0], maint = results[1];
  const v = currentVehicle();

  const planCards = plans.items.length ? `<div class="grid g-auto">${plans.items.map(p => {
    const pct = planProgress(p);
    const tone = pct >= 100 ? 'red' : pct >= 80 ? 'orange' : '';
    return `<div class="plan-card">
      <div class="top"><h4>${esc(p.name)}</h4>${statusBadge(p.status)}</div>
      <div class="nums">
        <div class="n"><div class="k">里程周期</div><div class="v">${p.interval_km ? bigNum(p.interval_km) + ' km' : '—'}</div></div>
        <div class="n"><div class="k">时间周期</div><div class="v">${p.interval_months ? p.interval_months + ' 个月' : '—'}</div></div>
        <div class="n"><div class="k">剩余</div><div class="v">${p.remaining_km !== null ? Math.round(p.remaining_km) + ' km' : '—'}</div></div>
      </div>
      <div>
        <div class="tiny muted">上次：${p.last_date ? esc(p.last_date) : '未记录'} ${p.last_mileage ? '· ' + bigNum(p.last_mileage) + ' km' : ''}</div>
        <div class="tiny muted" style="margin-top:3px">下次：${p.next_mileage ? bigNum(p.next_mileage) + ' km' : '—'} ${p.next_date ? '· ' + esc(p.next_date) : ''}</div>
        <div style="margin-top:7px">${bar(pct, tone)}</div>
      </div>
      <div class="actions">
        <button class="btn sm primary" data-act="plan-done" data-id="${p.id}">完成保养</button>
        <button class="btn sm" data-act="edit-plan" data-id="${p.id}">编辑</button>
        <span class="spacer"></span>
        <button class="icon-btn danger" data-act="del-plan" data-id="${p.id}" title="删除">${icon('trash', 'sm')}</button>
      </div>
    </div>`;
  }).join('')}</div>` : `<div class="card pad"><div class="empty" style="padding:30px"><div class="ill">${icon('wrench')}</div><h4>还没有保养计划</h4><p>为机油、滤芯、刹车油等设置更换周期，系统会自动计算下次保养。</p><button class="btn primary" data-act="add-plan">${icon('plus', 'sm')} 添加计划</button></div></div>`;

  const records = maint.items.length ? maint.items.map(m => maintenanceCard(m)).join('') : `<div class="card pad"><div class="empty" style="padding:34px"><div class="ill">${icon('doc')}</div><h4>还没有保养记录</h4><p>每次保养后记录项目、费用和门店，形成完整车况档案。</p><button class="btn" data-act="add-maintenance">${icon('plus', 'sm')} 添加记录</button></div></div>`;

  return `
  <div class="page-head">
    <div><h2>维修保养</h2><p>当前里程 ${bigNum(v.current_mileage)} km · 累计 ${money(maint.summary.total, 2)}</p></div>
    <div class="spacer"></div>
    <button class="btn" data-act="add-plan">${icon('plus', 'sm')} 计划</button>
    <button class="btn primary" data-act="add-maintenance">${icon('plus', 'sm')} 保养记录</button>
  </div>

  <div class="section">
    <div class="section-head"><h3>保养周期</h3><span class="count">${plans.items.length} 项</span></div>
    ${planCards}
  </div>

  <div class="card pad" style="padding:14px 16px;margin-top:22px">
    <div class="row wrap" style="gap:8px">
      <label class="field" style="flex:1.4;min-width:160px"><span>搜索项目 / 门店 / 备注</span><input type="text" data-filter="maint-q" value="${esc(mf.q)}" placeholder="输入后回车"></label>
      <label class="field" style="flex:1;min-width:130px"><span>开始日期</span><input type="date" data-filter="maint-start" value="${esc(mf.start)}"></label>
      <label class="field" style="flex:1;min-width:130px"><span>结束日期</span><input type="date" data-filter="maint-end" value="${esc(mf.end)}"></label>
    </div>
  </div>

  <div class="section">
    <div class="section-head"><h3>维修保养档案</h3><span class="count">${maint.summary.count} 条 · ${money(maint.summary.total, 2)}</span></div>
    <div class="grid" style="gap:12px">${records}</div>
  </div>`;
};

function maintenanceCard(m) {
  const items = (m.items || []).filter(i => i.name);
  const photos = m.photos || [];
  return `<div class="card pad">
    <div class="row" style="align-items:flex-start">
      <div class="grow">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <h4 style="margin:0;font-size:15px;font-weight:650">${esc(m.date)} · ${esc(m.items_summary || '保养')}</h4>
          ${m.mileage ? `<span class="badge">${bigNum(m.mileage)} km</span>` : ''}
        </div>
        <div class="tiny muted" style="margin-top:3px">${esc(m.shop || '未填门店')}${m.note ? ' · ' + esc(m.note) : ''}</div>
      </div>
      <div style="font-size:16px;font-weight:650;white-space:nowrap">${money(m.cost, 2)}</div>
      <div class="actions" style="opacity:1;display:flex;gap:2px">
        <button class="icon-btn" data-act="edit-maintenance" data-id="${m.id}" title="编辑">${icon('edit', 'sm')}</button>
        <button class="icon-btn danger" data-act="del-maintenance" data-id="${m.id}" title="删除">${icon('trash', 'sm')}</button>
      </div>
    </div>
    ${items.length ? `<div class="chips" style="margin-top:10px">${items.map(i => `<span class="chip" style="height:26px;pointer-events:none">${esc(i.name)}${i.brand ? ' · ' + esc(i.brand) : ''}</span>`).join('')}</div>` : ''}
    ${items.length ? `<details style="margin-top:10px"><summary class="tiny muted" style="cursor:pointer">查看明细（配件 ${money(m.parts_cost, 2)} / 工时 ${money(m.labor_cost, 2)}）</summary>
      <table class="table" style="margin-top:8px"><thead><tr><th>项目</th><th>品牌 / 规格</th><th class="num">数量</th><th class="num">单价</th><th class="num">小计</th></tr></thead><tbody>
      ${items.map(i => `<tr><td>${esc(i.name)}</td><td class="sub">${esc([i.brand, i.model_spec || i.spec].filter(Boolean).join(' ') || '—')}</td><td class="num">${i.qty || 1}</td><td class="num">${money(i.unit_price, 2)}</td><td class="num">${money(i.amount, 2)}</td></tr>`).join('')}
      </tbody></table></details>` : ''}
    ${photos.length ? `<div class="thumbs">${photos.map(p => `<a class="thumb" href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="保养照片"></a>`).join('')}</div>` : ''}
    ${(m.condition_before || m.condition_after) ? `<div class="grid g2" style="margin-top:10px;gap:10px">
      <div class="tiny muted">维修前：${esc(m.condition_before || '—')}</div>
      <div class="tiny muted">维修后：${esc(m.condition_after || '—')}</div></div>` : ''}
  </div>`;
}

/* ---------------- parts ---------------- */
VIEWS.parts = async function viewParts() {
  const results = await Promise.all([
    api(`/vehicles/${S.vid}/tires`),
    api(`/vehicles/${S.vid}/parts`),
  ]);
  const tires = results[0], parts = results[1];
  const tab = S.partsTab;
  const v = currentVehicle();

  const tireList = tires.items.length ? `<div class="grid g-auto">${tires.items.map(t => {
    const used = num(v.current_mileage) - num(t.install_mileage);
    let pct = 0;
    if (t.replace_km) pct = progressPct(used, t.replace_km);
    else if (t.life_months && t.remaining_days !== null) pct = progressPct(t.life_months * 30.4 - Math.max(t.remaining_days, 0), t.life_months * 30.4);
    const ageMonths = t.prod_date ? Math.floor((Date.now() - new Date(t.prod_date).getTime()) / 2629800000) : null;
    return `<div class="item-card">
      <div class="row-top">
        <div class="grow"><div class="tag">${esc(t.position || '未指定位置')}</div><h4>${esc(t.brand || '轮胎')} ${esc(t.model || '')}</h4><div class="spec">${esc(t.spec || '规格未填')}</div></div>
        ${statusBadge(t.status === 'retired' ? 'off' : t.status)}
      </div>
      <div class="facts">
        <span>安装 <b>${esc(t.install_date || '—')}</b></span>
        <span><b>${bigNum(t.install_mileage)}</b> km</span>
        <span>价格 <b>${money(t.price)}</b></span>
      </div>
      <div class="tiny muted" style="margin-top:8px">${[
        t.prod_date ? `生产 ${esc(t.prod_date)}${ageMonths !== null && ageMonths >= 0 ? ` · 已 ${ageMonths} 个月` : ''}` : '',
        t.remaining_km !== null ? `预计剩余 <b>${Math.round(t.remaining_km)}</b> km` : '',
        t.next_date ? esc(t.next_date) : '',
      ].filter(Boolean).join(' · ')}</div>
      <div style="margin-top:7px">${bar(pct, pct >= 90 ? 'red' : pct >= 75 ? 'orange' : 'green')}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn sm" data-act="rotate-tire" data-id="${t.id}">换位记录${t.rotations && t.rotations.length ? ' (' + t.rotations.length + ')' : ''}</button>
        <button class="btn sm" data-act="edit-tire" data-id="${t.id}">编辑</button>
        <span class="spacer"></span>
        <button class="icon-btn danger" data-act="del-tire" data-id="${t.id}">${icon('trash', 'sm')}</button>
      </div>
    </div>`;
  }).join('')}</div>` : `<div class="card pad"><div class="empty" style="padding:32px"><div class="ill">${icon('tire')}</div><h4>还没有轮胎记录</h4><p>记录品牌、规格与安装里程，系统会按周期提醒换位与更换。</p><button class="btn primary" data-act="add-tire">${icon('plus', 'sm')} 添加轮胎</button></div></div>`;

  const partList = parts.items.length ? `<div class="grid g-auto">${parts.items.map(p => {
    let pct = 0;
    if (p.life_km && p.install_mileage) pct = progressPct(num(v.current_mileage) - num(p.install_mileage), p.life_km);
    else if (p.life_months && p.install_date) pct = progressPct((Date.now() - new Date(p.install_date).getTime()) / 86400000, p.life_months * 30.4);
    return `<div class="item-card">
      <div class="row-top">
        <div class="grow"><div class="tag">${esc(p.status === 'retired' ? '已更换' : '使用中')}</div><h4>${esc(p.name || '易损件')}</h4><div class="spec">${esc([p.brand, p.spec].filter(Boolean).join(' · ') || '—')}</div></div>
        ${statusBadge(p.status === 'retired' ? 'off' : p.status)}
      </div>
      <div class="facts">
        <span>安装 <b>${esc(p.install_date || '—')}</b></span>
        <span><b>${bigNum(p.install_mileage)}</b> km</span>
        <span>价格 <b>${money(p.price)}</b></span>
      </div>
      <div class="tiny muted" style="margin-top:8px">${p.remaining_km !== null ? `预计剩余 <b>${Math.round(p.remaining_km)}</b> km` : ''}${p.next_date ? ` · ${esc(p.next_date)}` : ''}</div>
      <div style="margin-top:7px">${bar(pct, pct >= 90 ? 'red' : pct >= 75 ? 'orange' : 'green')}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn sm" data-act="edit-part" data-id="${p.id}">编辑</button>
        <span class="spacer"></span>
        <button class="icon-btn danger" data-act="del-part" data-id="${p.id}">${icon('trash', 'sm')}</button>
      </div>
    </div>`;
  }).join('')}</div>` : `<div class="card pad"><div class="empty" style="padding:32px"><div class="ill">${icon('wrench')}</div><h4>还没有易损件记录</h4><p>电瓶、雨刮器、刹车片等都可以登记使用时间和预计更换时间。</p><button class="btn primary" data-act="add-part">${icon('plus', 'sm')} 添加易损件</button></div></div>`;

  return `
  <div class="page-head">
    <div><h2>轮胎与零部件</h2><p>换位、寿命与更换提醒</p></div>
    <div class="spacer"></div>
    <button class="btn ${tab === 'tire' ? 'primary' : ''}" data-act="add-tire">${icon('plus', 'sm')} 轮胎</button>
    <button class="btn ${tab === 'part' ? 'primary' : ''}" data-act="add-part">${icon('plus', 'sm')} 易损件</button>
  </div>

  <div class="segmented" style="margin-bottom:16px">
    <button class="${tab === 'tire' ? 'active' : ''}" data-act="parts-tab" data-value="tire">轮胎 · ${tires.items.length}</button>
    <button class="${tab === 'part' ? 'active' : ''}" data-act="parts-tab" data-value="part">易损件 · ${parts.items.length}</button>
  </div>
  ${tab === 'tire' ? tireList : partList}`;
};

/* ---------------- fixed costs ---------------- */
VIEWS.fixed = async function viewFixed() {
  const d = await api(`/vehicles/${S.vid}/fixed`);
  const cards = d.items.length ? `<div class="grid g-auto">${d.items.map(f => {
    const c = fixedOf(f.category);
    return `<div class="item-card">
      <div class="row-top">
        <div class="cat-icon ${c.tone}" style="width:40px;height:40px">${icon(c.icon)}</div>
        <div class="grow"><div class="tag">${esc(c.label)}</div><h4>${esc(f.name || c.label)}</h4><div class="spec">${f.start_date ? esc(f.start_date) + ' → ' + esc(f.end_date || '—') : '未设置有效期'}</div></div>
        ${statusBadge(f.status)}
      </div>
      <div class="row" style="margin-top:12px;align-items:flex-end">
        <div><div class="tiny muted">金额</div><div style="font-size:20px;font-weight:650">${money(f.amount, 2)}</div></div>
        <span class="spacer"></span>
        <div style="text-align:right"><div class="tiny muted">续费日期</div><div class="tiny" style="font-weight:600">${esc(f.renew_date || f.end_date || '—')}</div>
        <div class="tiny muted">${f.days_left === null ? '' : daysText(f.days_left)}</div></div>
      </div>
      <div class="row" style="margin-top:12px">
        <button class="btn sm primary" data-act="renew-fixed" data-id="${f.id}">续费</button>
        <button class="btn sm" data-act="edit-fixed" data-id="${f.id}">编辑</button>
        <span class="spacer"></span>
        <button class="icon-btn danger" data-act="del-fixed" data-id="${f.id}">${icon('trash', 'sm')}</button>
      </div>
    </div>`;
  }).join('')}</div>` : `<div class="card pad"><div class="empty" style="padding:34px"><div class="ill">${icon('shield')}</div><h4>还没有固定支出</h4><p>交强险、商业险、车船税、年检、停车月租等都可以登记并提前提醒。</p><button class="btn primary" data-act="add-fixed">${icon('plus', 'sm')} 添加固定支出</button></div></div>`;

  return `
  <div class="page-head">
    <div><h2>固定支出</h2><p>共 ${money(d.summary.total, 2)} · ${d.items.length} 项</p></div>
    <div class="spacer"></div>
    <button class="btn primary" data-act="add-fixed">${icon('plus', 'sm')} 添加</button>
  </div>
  ${cards}`;
};

/* ---------------- mileage ---------------- */
VIEWS.mileage = async function viewMileage() {
  const results = await Promise.all([
    api(`/vehicles/${S.vid}/mileage`),
    api(`/vehicles/${S.vid}`),
  ]);
  const d = results[0], veh = results[1];
  const asc = d.items.slice().reverse();
  const chart = asc.length >= 2 ? lineChart(asc.map(i => ({ date: i.date, end_mileage: i.end_mileage })), 'mile') : '';
  return `
  <div class="page-head">
    <div><h2>里程记录</h2><p>当前 ${bigNum(veh.current_mileage)} km · ${d.items.length} 条记录</p></div>
    <div class="spacer"></div>
    <button class="btn primary" data-act="add-mileage">${icon('plus', 'sm')} 记录里程</button>
  </div>
  <div class="grid g3">
    ${tile('当前里程', bigNum(veh.current_mileage) + ' km')}
    ${tile('购车里程', bigNum(veh.purchase_mileage) + ' km')}
    ${tile('累计行驶', bigNum(Math.max(num(veh.current_mileage) - num(veh.purchase_mileage), 0)) + ' km')}
  </div>
  ${chart ? `<div class="card pad" style="margin-top:16px"><div class="section-head" style="margin:0 0 8px"><h3>里程趋势</h3></div>${chart}</div>` : ''}
  <div class="section">
    <div class="card flush list">
      ${d.items.length ? d.items.map(m => `<div class="list-row">
        <div class="cat-icon orange">${icon('gauge')}</div>
        <div class="grow"><div class="t">${esc(m.date)} ${m.distance ? `<span class="badge blue">${bigNum(m.distance)} km</span>` : ''}</div>
        <div class="d">${bigNum(m.start_mileage)} → ${bigNum(m.end_mileage)} km${m.note ? ' · ' + esc(m.note) : ''}</div></div>
        <div class="actions"><button class="icon-btn" data-act="edit-mileage" data-id="${m.id}">${icon('edit', 'sm')}</button>
        <button class="icon-btn danger" data-act="del-mileage" data-id="${m.id}">${icon('trash', 'sm')}</button></div>
      </div>`).join('') : `<div class="empty" style="padding:38px"><div class="ill">${icon('gauge')}</div><h4>还没有里程记录</h4><p>加油、保养记录带里程时会自动更新当前里程，也可以手动补录。</p></div>`}
    </div>
  </div>`;
};

/* ---------------- reminders ---------------- */
VIEWS.reminders = async function viewReminders() {
  const results = await Promise.all([
    api(`/vehicles/${S.vid}/reminders`),
    api(`/vehicles/${S.vid}/dashboard`),
    api('/settings'),
  ]);
  const rem = results[0], dash = results[1], cfg = results[2];
  const configured = !!(cfg.bark_url || cfg.webhook_url);
  const auto = dash.upcoming.filter(u => u.type !== 'reminder');
  return `
  <div class="page-head">
    <div><h2>提醒事项</h2><p>保养、保险、年检到期与自定义待办</p></div>
    <div class="spacer"></div>
    <button class="btn primary" data-act="add-reminder">${icon('plus', 'sm')} 添加提醒</button>
  </div>

  <div class="notice ${configured ? '' : 'warn'}">
    ${icon(configured ? 'bell' : 'dots')}
    <div class="grow">${configured ? '通知渠道已配置，系统会自动推送临期提醒。' : '尚未配置通知渠道。可前往设置填写 Bark 或 Webhook 地址，接收保养、保险到期提醒。'}
    ${configured ? '' : ' <a href="#" data-act="nav" data-view="settings" style="font-weight:600">去设置 →</a>'}</div>
    <button class="btn sm" data-act="scan-notify">立即检查</button>
  </div>

  <div class="section">
    <div class="section-head"><h3>系统提醒</h3><span class="count">${auto.length} 项</span></div>
    <div class="card flush list">
      ${auto.length ? auto.map(u => upcomingRow(u)).join('') : `<div class="empty" style="padding:30px"><p>保养、保险与零部件都在正常范围内。</p></div>`}
    </div>
  </div>

  <div class="section">
    <div class="section-head"><h3>自定义提醒</h3><span class="count">${rem.items.filter(r => !r.done).length} 项待处理</span></div>
    <div class="card flush list">
      ${rem.items.length ? rem.items.map(r => `<div class="list-row" style="opacity:${r.done ? .55 : 1}">
        <button class="cat-icon ${r.done ? 'green' : 'blue'}" data-act="toggle-reminder" data-id="${r.id}" data-done="${r.done ? 1 : 0}" title="标记完成">${icon(r.done ? 'check' : 'bell')}</button>
        <div class="grow"><div class="t" style="${r.done ? 'text-decoration:line-through' : ''}">${esc(r.title)}</div>
        <div class="d">${r.due_date ? esc(r.due_date) : '无日期'}${r.due_mileage ? ' · ' + bigNum(r.due_mileage) + ' km' : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
        <div class="tiny muted">${r.done ? '已完成' : daysText(r.days_left)}</div>
        <button class="icon-btn danger" data-act="del-reminder" data-id="${r.id}">${icon('trash', 'sm')}</button>
      </div>`).join('') : `<div class="empty" style="padding:30px"><p>暂无自定义提醒。</p></div>`}
    </div>
  </div>`;
};
