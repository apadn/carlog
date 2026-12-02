'use strict';
/* ==========================================================================
   车库管家 · 统计 / 车辆档案 / 设置
   ========================================================================== */

VIEWS.stats = async function viewStats() {
  let qs = '';
  if (S.statPeriod === 'custom') {
    const p = new URLSearchParams();
    if (S.statStart) p.set('start', S.statStart);
    if (S.statEnd) p.set('end', S.statEnd);
    qs = p.toString();
  } else {
    qs = 'period=' + S.statPeriod;
  }
  const v = currentVehicle();
  const electric = v.energy_type === 'electric';
  const st = await api(`/vehicles/${S.vid}/stats?` + qs);
  const energyCat = electric ? 'charge' : 'fuel';
  const energyUnit = electric ? 'kWh' : 'L';
  const energyDetail = await api(`/vehicles/${S.vid}/energy?category=${energyCat}&limit=10`);
  const es = energyDetail.summary;
  const bdList = st.breakdown.filter(b => b.amount > 0).length ? st.breakdown.filter(b => b.amount > 0) : st.breakdown;
  const maxRatio = Math.max.apply(null, bdList.map(b => b.ratio).concat([1]));

  // 每公里成本只算油/电，里程为 0 时不编造数字
  const kmDist = st.filtered ? st.distance_period : st.distance_total;
  const kmCost = st.filtered ? st.period_cost_per_km : st.cost_per_km;
  const kmRunning = st.filtered ? st.period_running_cost_per_km : st.running_cost_per_km;
  const kmValue = kmDist > 0
    ? `¥${(kmCost || 0).toFixed(2)}<span class="tiny muted">/km</span>`
    : `—<span class="tiny muted"> 无里程</span>`;
  const kmNote = kmDist > 0
    ? `养车全部 ¥${(kmRunning || 0).toFixed(2)}/km${st.filtered ? '' : ` · 含购车 ¥${(st.cost_per_km_all || 0).toFixed(2)}/km`}`
    : '补一条里程记录后计算';

  const tiles = [
    [st.filtered ? '购车成本（累计）' : '购车成本', st.purchase_cost, '一次性投入'],
    ['维修保养', st.maintenance_cost, '含配件与工时'],
    ['燃油费用', st.fuel_cost, `${st.fuel.count} 次加油`],
    ['充电费用', st.charge_cost, `${st.charge.count} 次充电`],
    ['保险规费', st.fixed_cost, '保险 / 税费 / 年检'],
    ['日常其他', st.other_cost, '停车 / 洗车 / 罚款等'],
  ].map(row => tile(row[0], money(row[1]), row[2])).join('');

  return `
  <div class="page-head">
    <div><h2>成本统计</h2><p>全生命周期用车成本与结构</p></div>
    <div class="spacer"></div>
    <div class="segmented">
      ${[['month', '本月'], ['quarter', '本季'], ['year', '今年'], ['all', '全部'], ['custom', '自定义']].map(p =>
        `<button class="${S.statPeriod === p[0] ? 'active' : ''}" data-act="stat-period" data-value="${p[0]}">${p[1]}</button>`).join('')}
    </div>
  </div>
  ${S.statPeriod === 'custom' ? `<div class="card pad" style="margin-bottom:14px"><div class="row wrap">
    <label class="field" style="flex:1"><span>开始</span><input type="date" data-filter="stat-start" value="${esc(S.statStart)}"></label>
    <label class="field" style="flex:1"><span>结束</span><input type="date" data-filter="stat-end" value="${esc(S.statEnd)}"></label>
    <button class="btn primary" data-act="apply-custom">应用</button>
  </div></div>` : ''}

  <div class="card pad">
    <div class="row stats-summary" style="align-items:flex-end;flex-wrap:wrap;gap:14px">
      <div class="grow">
        <div class="tiny muted">${st.filtered ? '本期养车花费' : '累计总花费（含购车）'}</div>
        <div style="font-size:36px;font-weight:650;letter-spacing:-.03em;line-height:1.15;margin-top:2px">${money(st.filtered ? st.period_cost : st.total_cost, 2)}</div>
        <div class="tiny muted" style="margin-top:2px">${st.filtered ? `期间行驶 ${bigNum(st.distance_period)} km · 不含购车` : `养车成本 ${money(st.running_cost, 2)} · 行驶 ${bigNum(st.distance_total)} km`}</div>
      </div>
      <div style="text-align:right">
        <div class="tiny muted">${st.filtered ? '本期每公里油电成本' : '每公里油电成本'}</div>
        <div style="font-size:22px;font-weight:650">${kmValue}</div>
        <div class="tiny muted">${kmNote}</div>
      </div>
    </div>
    <div class="breakdown-bar" style="margin-top:18px">
      ${bdList.filter(b => b.ratio > 0).map(b => `<i style="width:${b.ratio}%;background:${b.color}" title="${esc(b.label)} ${b.ratio}%"></i>`).join('')}
    </div>
    <div class="legend">
      ${bdList.map(b => `<div class="item"><span class="sw" style="background:${b.color}"></span>${b.label} <b>${b.ratio}%</b></div>`).join('')}
    </div>
  </div>

  <div class="grid g3" style="margin-top:16px">${tiles}</div>

  <div class="grid g4" style="margin-top:16px">
    ${tile('月均养车', money(st.monthly_avg), `持有 ${st.months_owned} 个月`)}
    ${tile('期间行驶', bigNum(st.distance_period) + ' km', '里程记录汇总')}
    ${tile(electric ? '平均电耗' : '平均油耗', (electric ? st.charge.consumption : st.fuel.consumption).toFixed(2), electric ? 'kWh/100km' : 'L/100km')}
    ${tile(electric ? '每公里电费' : '每公里油费', '¥' + (electric ? st.charge.cost_per_km : st.fuel.cost_per_km).toFixed(2), '能源成本')}
  </div>

  <div class="section">
    <div class="section-head"><h3>支出结构</h3><span class="count">${st.filtered ? '占本期花费比例' : '占总花费比例'}</span></div>
    <div class="card pad">
      ${bdList.map(b => `<div class="ratio-row">
        <div class="name">${b.label}</div>
        <div class="bar"><i style="width:${(b.ratio / maxRatio) * 100}%;background:${b.color}"></i></div>
        <div class="pct">${b.ratio}%</div>
        <div class="val">${money(b.amount)}</div>
      </div>`).join('')}
    </div>
  </div>

  <div class="section">
    <div class="section-head"><h3>近 12 个月趋势</h3><span class="count">按月汇总</span></div>
    <div class="card pad">${barChart(st.trend)}</div>
  </div>

  ${energyDetail.items.length ? `
  <div class="section">
    <div class="section-head"><h3>${electric ? '充电明细与单次电耗' : '加油明细与单次油耗'}</h3>
      <span class="count">满箱法近似 · 最近 ${energyDetail.items.length} 次</span></div>
    <div class="card pad">
      <div class="row" style="margin-bottom:14px">
        <div>
          <div class="tiny muted">平均${electric ? '电耗' : '油耗'}</div>
          <div style="font-size:22px;font-weight:650">${(es.consumption || 0).toFixed(2)}<span class="tiny muted"> ${energyUnit}/100km</span></div>
        </div>
        <div style="margin-left:28px">
          <div class="tiny muted">每公里能源成本</div>
          <div style="font-size:22px;font-weight:650">¥${(es.cost_per_km || 0).toFixed(2)}<span class="tiny muted">/km</span></div>
        </div>
        <span class="spacer"></span>
        <div style="text-align:right">
          <div class="tiny muted">可计算区间</div>
          <div style="font-size:22px;font-weight:650">${es.segments || 0}<span class="tiny muted"> 段</span></div>
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="table">
          <thead><tr>
            <th>日期</th><th class="num">里程 km</th><th class="num">行驶 km</th>
            <th class="num">${energyUnit}</th><th class="num">单价</th><th class="num">金额</th>
            <th class="num">${electric ? '电耗' : '油耗'}</th>
          </tr></thead>
          <tbody>
            ${energyDetail.items.map(it => `<tr>
              <td>${esc(it.date)}</td>
              <td class="num">${it.mileage ? bigNum(it.mileage) : '—'}</td>
              <td class="num">${it.energy && it.energy.distance ? bigNum(it.energy.distance) : '—'}</td>
              <td class="num">${it.volume ? Number(Number(it.volume).toFixed(2)) : '—'}</td>
              <td class="num">${it.unit_price ? '¥' + Number(Number(it.unit_price).toFixed(3)) : '—'}</td>
              <td class="num">${money(it.amount, 2)}</td>
              <td class="num">${it.energy && it.energy.consumption ? it.energy.consumption + ' ' + energyUnit + '/100km' : '—'}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="tiny muted" style="margin-top:10px">计算方式：本次${energyUnit} ÷（本次里程 − 上次里程）× 100，需要连续两次以上带里程的${electric ? '充电' : '加油'}记录，缺里程或单次记录会显示 “—”。</div>
    </div>
  </div>` : ''}

  <div class="section">
    <div class="section-head"><h3>导出报表</h3><span class="count">CSV / Excel / PDF</span></div>
    <div class="card pad">
      <div class="row wrap">
        <a class="btn" href="/api/export/csv?vid=${S.vid}&kind=timeline">${icon('download', 'sm')} 时间线 CSV</a>
        <a class="btn" href="/api/export/csv?vid=${S.vid}&kind=expenses">${icon('download', 'sm')} 支出 CSV</a>
        <a class="btn" href="/api/export/csv?vid=${S.vid}&kind=maintenance">${icon('download', 'sm')} 保养 CSV</a>
        <a class="btn primary" href="/api/export/xlsx?vid=${S.vid}">${icon('download', 'sm')} Excel 报表</a>
        <a class="btn" href="/api/export/pdf?vid=${S.vid}">${icon('download', 'sm')} PDF 报告</a>
      </div>
      <div class="tiny muted" style="margin-top:10px">报表包含车辆概览、支出明细、保养记录与固定支出。</div>
    </div>
  </div>`;
};

VIEWS.vehicles = async function viewVehicles() {
  const d = await api('/vehicles');
  const cards = d.vehicles.map(v => `<div class="v-card hover-card">
    <div class="cover">${v.photo_url ? `<img src="${esc(v.photo_url)}" alt="">` : icon('car', 'lg')}</div>
    <div class="body">
      <h4>${esc(v.brand)} ${esc(v.model)}</h4>
      <div class="plate">${esc(v.plate || '未上牌')} · ${v.year || '—'} 款 · ${v.energy_type === 'electric' ? '纯电' : (v.energy_type === 'phev' ? '插混' : '燃油')}</div>
      <div class="meta">
        <div class="m"><div class="k">当前里程</div><div class="v">${bigNum(v.current_mileage)} km</div></div>
        <div class="m"><div class="k">累计养车</div><div class="v">${money(v.summary.running_cost)}</div></div>
      </div>
      <div class="foot">
        <button class="btn sm" data-act="vehicle-detail" data-id="${v.id}">档案与文件</button>
        <button class="btn sm" data-act="edit-vehicle" data-id="${v.id}">编辑</button>
        <span class="spacer"></span>
        <button class="icon-btn danger" data-act="del-vehicle" data-id="${v.id}">${icon('trash', 'sm')}</button>
      </div>
    </div>
  </div>`).join('');

  return `
  <div class="page-head">
    <div><h2>车辆档案</h2><p>${d.vehicles.length} 辆车 · 多车独立管理</p></div>
    <div class="spacer"></div>
    <button class="btn primary" data-act="add-vehicle">${icon('plus', 'sm')} 添加车辆</button>
  </div>
  <div class="grid g-auto">
    ${cards}
    <button class="card pad" data-act="add-vehicle" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:210px;border-style:dashed;background:transparent;color:var(--muted)">
      <div class="cat-icon" style="width:44px;height:44px;border-radius:14px">${icon('plus', 'lg')}</div>
      <span style="font-size:13px">添加车辆</span>
    </button>
  </div>
  ${d.vehicles.length ? `<div class="section"><div class="notice">${icon('car')}<div>所有车辆数据保存在本地 SQLite 数据库中，建议在「设置」中定期备份。</div></div></div>` : ''}`;
};

VIEWS.settings = async function viewSettings() {
  const results = await Promise.all([api('/settings'), api('/backup/list'), api('/auth/status'), api('/notify/logs?limit=8')]);
  const cfg = results[0], backups = results[1], auth = results[2], logs = results[3];
  const barkOn = !!(cfg.bark_url || '').trim();
  const hookOn = !!(cfg.webhook_url || '').trim();
  const ready = barkOn || hookOn;
  const channels = [barkOn ? 'Bark' : '', hookOn ? 'Webhook' : ''].filter(Boolean).join(' + ');
  return `
  <div class="page-head"><div><h2>设置</h2><p>通知、账号安全与数据管理</p></div>
    <span class="spacer"></span>
    <span class="tiny muted">${S.appVersion ? 'v' + esc(S.appVersion) : ''}</span></div>

  <div class="section" style="margin-top:4px">
    <div class="section-head"><h3>提醒通知</h3>
      <span class="badge ${ready ? 'green dot' : 'orange'}">${ready ? '已配置 · ' + channels : '未配置渠道'}</span></div>

    <div class="notice" style="margin-bottom:12px">${icon('bell')}<div><b>推送时机</b>：保险到期、年检、保养计划、提醒事项进入「提前提醒天数」范围内时推送一次；同一条事项只推一次，状态变化才会再推。</div></div>

    <form class="card pad" data-form="settings">
      <div class="form-section">渠道一 · Bark（iPhone 免费推送）</div>
      <div class="form-grid">
        <label class="field span2"><span>Bark 推送地址</span>
          <input type="url" name="bark_url" value="${esc(cfg.bark_url || '')}" placeholder="https://api.day.app/你的Key">
          <span class="hint">在 Bark App 首页复制「服务器地址」，只保留到 Key 这一层，例如 https://api.day.app/AbCdEf123；不要再带后面的标题与内容，系统会自己拼。</span></label>
      </div>

      <div class="form-section">渠道二 · Webhook（POST JSON，适合自建服务）</div>
      <div class="form-grid">
        <label class="field span2"><span>Webhook 地址</span>
          <input type="url" name="webhook_url" value="${esc(cfg.webhook_url || '')}" placeholder="https://example.com/hook"></label>
        <div class="span2">
          <div class="hint">每次推送会向该地址 POST 下面这段 JSON（3 秒超时，返回 2xx 算成功）。可直接对接 n8n、Node-RED、自建脚本；企业微信、钉钉机器人字段不同，需要在中间做一次转换。</div>
          <pre class="code-sample">{"title": "沪A12345 · 保险到期", "body": "商业险 · 剩余 7 天", "text": "沪A12345 · 保险到期\\n商业险 · 剩余 7 天"}</pre>
        </div>
      </div>

      <div class="form-section">提醒规则</div>
      <div class="form-grid">
        <label class="field"><span>提前提醒天数</span>
          <input type="number" name="remind_days" min="1" max="120" value="${esc(cfg.remind_days || '30')}">
          <span class="hint">到期前 N 天进入提醒队列，可填 1–120。</span></label>
        <div class="field"><span>自动检查</span>
          <label class="switch-row" style="height:36px">
            <span class="grow tiny muted">每小时扫描一次，有新的临期事项就推送</span>
            <label class="switch"><input type="checkbox" name="auto_scan" ${cfg.auto_scan === '1' ? 'checked' : ''}><i></i></label>
          </label>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="btn" data-act="test-notify">发送测试消息</button>
        <button type="button" class="btn" data-act="scan-notify">立即检查并推送</button>
        <span class="spacer"></span>
        <button class="btn primary" type="submit">保存设置</button>
      </div>
      <div class="tiny muted" style="margin-top:10px">「发送测试消息」会立刻向上面填写的渠道各发一条，用来验证地址是否可用；「立即检查并推送」只处理当前已有的临期事项。</div>
    </form>

    ${logs.items.length ? `<div class="card" style="margin-top:12px">
      <div class="list">
        <div class="list-row"><div class="grow"><div class="t" style="font-weight:600">最近推送记录</div><div class="d">最多显示 8 条，失败会标红并给出原因</div></div></div>
        ${logs.items.map(l => `<div class="list-row">
          <div class="cat-icon ${l.ok ? 'green' : 'red'}">${icon(l.ok ? 'check' : 'close')}</div>
          <div class="grow"><div class="t">${esc(l.title)}</div><div class="d">${esc(l.created_at)}${l.channel ? ' · ' + esc(l.channel) : ''}${l.error ? ' · ' + esc(l.error) : ''}</div></div>
          <span class="badge ${l.ok ? 'green' : 'red'}">${l.ok ? '成功' : '失败'}</span>
        </div>`).join('')}
      </div>
    </div>` : ''}
  </div>

  <div class="section">
    <div class="section-head"><h3>账号与安全</h3><span class="count">登录密码保护</span></div>
    <div class="card pad">
      <div class="row" style="margin-bottom:${auth.env_locked ? '0' : '16px'}">
        <div class="cat-icon green">${icon('shield')}</div>
        <div class="grow">
          <div class="t" style="font-weight:600">登录保护已开启</div>
          <div class="d tiny muted" style="margin-top:2px">${auth.env_locked ? '密码由环境变量 APP_PASSWORD 管理，修改后需重启容器' : '密码经 PBKDF2 加密保存在本机，首次访问需登录'}</div>
        </div>
        <span class="badge green dot">已启用</span>
      </div>
      ${auth.env_locked ? '' : `
      <form data-form="password">
        <div class="form-grid">
          ${fInput('原密码', 'old_password', '', 'password', 'autocomplete="current-password"')}
          ${fInput('新密码', 'new_password', '', 'password', 'minlength="6" autocomplete="new-password" placeholder="至少 6 位"')}
          ${fInput('确认新密码', 'confirm_password', '', 'password', 'autocomplete="new-password"')}
        </div>
        <div class="form-actions">
          <span class="spacer"></span>
          <button class="btn primary" type="submit">更新密码</button>
        </div>
      </form>`}
      <div class="form-actions" style="border-top:${auth.env_locked ? '0' : '1px solid var(--line)'}">
        <span class="tiny muted">退出后需要重新输入密码</span>
        <span class="spacer"></span>
        <button class="btn" type="button" data-act="logout">${icon('logout', 'sm')} 退出登录</button>
      </div>
    </div>
  </div>

  <div class="section">
    <div class="section-head"><h3>数据备份</h3><span class="count">每日自动备份，保留最近 10 份</span></div>
    <div class="card">
      <div class="list">
        <div class="list-row">
          <div class="cat-icon blue">${icon('download')}</div>
          <div class="grow"><div class="t">立即备份</div><div class="d">导出当前完整的 SQLite 数据库</div></div>
          <button class="btn sm primary" data-act="backup-now">备份</button>
        </div>
        <div class="list-row">
          <div class="cat-icon orange">${icon('upload')}</div>
          <div class="grow"><div class="t">恢复备份</div><div class="d">上传 .db 文件覆盖当前数据（会先自动备份）</div></div>
          <label class="btn sm">选择文件<input type="file" accept=".db" data-restore-input hidden></label>
        </div>
        <div class="list-row">
          <div class="cat-icon purple">${icon('doc')}</div>
          <div class="grow"><div class="t">导出 / 导入 JSON</div><div class="d">可读文本格式，便于迁移与长期归档</div></div>
          <div class="row" style="gap:6px">
            <a class="btn sm" href="/api/export/json">导出</a>
            <label class="btn sm">导入<input type="file" accept=".json" data-import-input hidden></label>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <div class="list">
        ${backups.items.length ? backups.items.map(b => `<div class="list-row">
          <div class="cat-icon">${icon('clock')}</div>
          <div class="grow"><div class="t">${esc(b.name)}</div><div class="d">${esc(b.time)} · ${(b.size / 1024).toFixed(0)} KB</div></div>
          <a class="btn sm" href="/api/backup/file/${encodeURIComponent(b.name)}">下载</a>
        </div>`).join('') : `<div class="list-row"><div class="grow"><div class="d">暂无备份文件，点击上方「备份」创建。</div></div></div>`}
      </div>
    </div>
  </div>

  <div class="section">
    <div class="notice">${icon('shield')}<div>全部数据只保存在本机：Docker 部署时位于挂载的 data 目录。定期备份可防止设备故障导致数据丢失。</div></div>
  </div>`;
};

/* ---------------- timeline ---------------- */
VIEWS.timeline = async function viewTimeline() {
  const d = await api(`/vehicles/${S.vid}/timeline?limit=300`);
  const types = [['all', '全部'], ['expense', '支出'], ['maintenance', '保养'], ['fixed', '固定支出'], ['tire', '轮胎'], ['part', '配件']];
  const items = d.items.filter(i => S.tlFilter === 'all' || i.type === S.tlFilter);
  const tone = { expense: 'blue', maintenance: 'purple', fixed: 'orange', tire: '', part: '' };
  const icMap = { expense: 'wallet', maintenance: 'wrench', fixed: 'shield', tire: 'tire', part: 'wrench' };
  const total = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const list = items.length ? `<div class="card pad" style="padding:18px 22px">
      <div class="timeline">
        ${items.map(it => `<div class="tl-item ${tone[it.type] || ''}">
          <div class="row" style="align-items:flex-start;gap:12px">
            <div class="grow">
              <div class="t">${esc(it.title)} <span class="badge">${esc(it.date || '—')}</span></div>
              <div class="d">${esc(it.subtitle || '')}${it.mileage ? ' · ' + bigNum(it.mileage) + ' km' : ''}</div>
            </div>
            <div style="font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap">${it.amount ? money(it.amount, 2) : ''}</div>
          </div>
        </div>`).join('')}
      </div>
    </div>` : `<div class="card pad"><div class="empty" style="padding:40px"><div class="ill">${icon('clock')}</div><h4>暂无记录</h4><p>记录支出、保养或零部件后，这里会形成完整的车辆时间线。</p></div></div>`;

  return `
  <div class="page-head">
    <div><h2>车辆时间线</h2><p>${items.length} 条记录 · 合计 ${money(total, 2)}</p></div>
    <div class="spacer"></div>
    <a class="btn" href="/api/export/csv?vid=${S.vid}&kind=timeline">${icon('download', 'sm')} 导出 CSV</a>
  </div>
  <div class="chips" style="margin-bottom:16px">
    ${types.map(t => `<button class="chip ${S.tlFilter === t[0] ? 'active' : ''}" data-act="tl-filter" data-value="${t[0]}">${t[1]}</button>`).join('')}
  </div>
  ${list}`;
};
