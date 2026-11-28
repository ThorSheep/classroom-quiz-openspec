/** 前端選取仍受伺服器的參與者及帳號清單限制。 */
export function visibleActivityId(authenticated: boolean, membership: string | null, selected: string, entries: {id: string; phase: string}[]) {
  if (authenticated) return entries.some(a => a.id === selected) ? selected : entries[0]?.id;
  // 學生沒有歷史清單，但原參與者仍能用舊活動連結讀取已結束結果。
  return entries.some(a => a.id === selected && a.phase === 'ENDED') ? selected : membership;
}

/** 活動建立時間與匯出時間是不同資訊；此函式不改原名稱。 */
export function activityLabel(title: string, createdAt: number) {
  const parts = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).formatToParts(new Date(createdAt));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${title}（${get('year')}/${get('month')}/${get('day')} ${get('dayPeriod')}${get('hour')}:${get('minute')}:${get('second')}）`;
}
