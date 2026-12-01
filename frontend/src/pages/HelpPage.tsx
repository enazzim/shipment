import { FLOW, START, topicFor, type HelpTopic } from '../help/content';

function TopicView({ topic, level }: { topic: HelpTopic; level: 'h2' | 'h3' }) {
  const H = level;
  return (
    <section className="help-topic">
      <H>{topic.title}</H>
      <p className="help-summary">{topic.summary}</p>
      {topic.blocks.map(b => (
        <div key={b.h} className="help-block">
          <h3 className="help-h">{b.h}</h3>
          {b.steps && <ol>{b.steps.map(s => <li key={s}>{s}</li>)}</ol>}
          {b.bullets && <ul>{b.bullets.map(s => <li key={s}>{s}</li>)}</ul>}
          {b.note && <p className="help-note">{b.note}</p>}
        </div>
      ))}
    </section>
  );
}

/** 화면별 사용설명서. 입력 화면 위에 덮어 보여 주고, 돌아가면 입력하던 상태 그대로다. */
export function HelpPage({ tab, onBack }: { tab: string; onBack: () => void }) {
  const topic = topicFor(tab);
  return (
    <div className="help-page">
      <p><button className="help-back" onClick={onBack}>← 화면으로 돌아가기</button></p>
      {topic ? <TopicView topic={topic} level="h2" /> : <p>이 화면의 설명이 없습니다.</p>}
      {tab === 'admin' && <TopicView topic={START} level="h3" />}
      <hr />
      <TopicView topic={FLOW} level="h3" />
      <p><button className="help-back" onClick={onBack}>← 화면으로 돌아가기</button></p>
    </div>
  );
}
