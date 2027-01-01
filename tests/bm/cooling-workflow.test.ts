import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CoolingWorkflow, { coolingSteps } from '../../src/components/bm/CoolingWorkflow.jsx';

describe('cooling load steps', () => {
  const html = renderToStaticMarkup(createElement(CoolingWorkflow as any));
  it('shows six steps with only the building model current', () => {
    expect(coolingSteps.map((s: string[]) => s[1])).toEqual(['Building model', 'Design conditions', 'Envelope', 'Internal gains', 'Airflow', 'Results']);
    expect(html.match(/<li /g)).toHaveLength(6);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Step 1, Building model, Current step"');
    expect(html.match(/, Planned"/g)).toHaveLength(5);
  });
  it('offers no way into a planned step', () => {
    expect(html).not.toMatch(/<a |href=/);
    expect(html).not.toMatch(/<button[^>]*class="cw-step"/);
    expect(html).toMatch(/<button[^>]*class="cw-next"[^>]*disabled/);
    expect(html).toContain('Steps 2–6 planned');
    expect(html).not.toMatch(/\d+ ?%/);
  });
  it('a step id alone does not open it: navigation needs the project controller', () => {
    const h = renderToStaticMarkup(createElement(CoolingWorkflow as any, { enabled: ['model', 'conditions'] }));
    expect(h).not.toMatch(/<button[^>]*class="cw-step"/);
  });
});
