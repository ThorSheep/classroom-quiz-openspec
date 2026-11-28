import { useState } from 'react';
import type { ActivityView } from '../shared/types';

export function Results({ activity }: { activity: ActivityView }) {
  const [filter, setFilter] = useState<'all' | 'question'>('all');
  const [question, setQuestion] = useState(activity.questions[0]?.no ?? '');
  const submissions = [...activity.submissions].filter(s => filter === 'all' || s.no === question)
    .sort((a,b) => (a.receiptSequence ?? Number.MAX_SAFE_INTEGER) - (b.receiptSequence ?? Number.MAX_SAFE_INTEGER));
  const groupName = (number: number) => {
    const group = activity.groups.find(g => g.number === number);
    return `第${number}組${group?.name ? '-' + group.name : ''}`;
  };
  return <>
    <div className="section-top"><h3>各組作答狀況</h3><span className="muted small">完整組名・依同題接受順序判定</span></div>
    <p className="muted small">左右捲動可比較所有題目；搶答成功與受理狀態均以文字標示。</p>
    <div className="matrix-scroll"><table className="matrix"><thead><tr>
      <th scope="col">組別</th><th scope="col">參與狀態</th><th scope="col">提交總數</th>
      {activity.questions.map(q => <th scope="col" key={q.no}>第 {q.no} 題</th>)}
    </tr></thead><tbody>{activity.groups.map(g => <tr key={g.number}>
      <th scope="row" className="group-name">{groupName(g.number)}</th>
      <td><span className="badge">{g.available ? '未加入' : '已加入'}</span></td>
      <td>已提交 {activity.submissions.filter(s => s.groupNo === g.number).length} 題</td>
      {activity.questions.map(q => {
        const answer = activity.submissions.find(s => s.no === q.no && s.groupNo === g.number);
        return <td key={q.no} className={answer?.rank === 1 ? 'success-cell' : ''}>{answer
          ? <><span className={answer.rank === 1 ? 'badge winner' : 'badge'}>{answer.rank === 1 ? '搶答成功' : '已受理'}</span><small>已受理・收件序號 {answer.receiptSequence ?? '未記錄'}</small></>
          : <span className="muted">尚未作答</span>}</td>;
      })}
    </tr>)}</tbody></table></div>
    <details className="answers-list"><summary>完整答案清單（{activity.submissions.length} 筆）</summary>
      <p className="muted small">全場收件序號追蹤所有題目的受理順序；本題搶答順位只比較同一題，題組完整送出共用一個順位。</p>
      <div className="actions" aria-label="答案分類">
        <button aria-pressed={filter === 'all'} className={filter === 'all' ? 'primary' : ''} onClick={() => setFilter('all')}>全部收件</button>
        <button aria-pressed={filter === 'question'} className={filter === 'question' ? 'primary' : ''} onClick={() => setFilter('question')}>依題目</button>
        {filter === 'question' && <select aria-label="篩選題目" value={question} onChange={e => setQuestion(e.target.value)}>{activity.questions.map(q => <option key={q.no} value={q.no}>第 {q.no} 題</option>)}</select>}
      </div>
      <div className="matrix-scroll"><table className="answer-table"><thead><tr>
        <th scope="col">全場收件序號</th><th scope="col">題號</th><th scope="col">本題搶答順位</th><th scope="col">組別</th><th scope="col">子題與答案</th>
      </tr></thead><tbody>{submissions.map(s => <tr key={`${s.no}-${s.groupNo}`}>
        <td><span className="badge">{s.receiptSequence == null ? '未記錄' : `全場 ${s.receiptSequence}`}</span></td>
        <td>第 {s.no} 題</td><td><span className="badge rank-badge">本題第 {s.rank} 名</span></td><td className="group-name">{groupName(s.groupNo)}</td>
        <td>{activity.questions.find(q => q.no === s.no)?.parts.map((p,i) => <div className="answer-part" key={i}>
          <div>{p.label && `（${p.label}）`}{p.prompt}</div><p className="full-answer">{s.answers[i]}</p>
        </div>)}</td>
      </tr>)}</tbody></table></div>
      {!submissions.length && <p className="empty">目前分類無有效收件</p>}
    </details>
  </>;
}
