import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { checkOutbound, type Entity, type Receipt } from '@envoy/core';
import { CloudPreview } from './CloudPreview';

const money: Entity = { type: 'MONEY', value: '$4,500', start: 0, end: 6, confidence: 1, source: 'rules' };
const receipt: Receipt = {
  found: {},
  foundTotal: 1,
  sharedTags: [],
  keptTotal: 1,
  charsSent: 10,
  clausesSent: 1,
  pagesTotal: 1,
  pagesSent: 1,
  steps: [],
  mode: 'basic',
  sharedByUser: 0,
};

describe('CloudPreview when the guard blocks', () => {
  it('shows where the detail is and hides it in one tap', () => {
    const outbound = 'Ask [LANDLORD]: the rent is 4,500 a month.';
    const guard = checkOutbound(outbound, [money], { knownTags: ['[LANDLORD]'] });
    const dispatch = vi.fn();
    render(
      <CloudPreview
        outbound={outbound}
        guard={guard}
        receipt={receipt}
        edited={false}
        sending={false}
        dispatch={dispatch}
        onApprove={() => {}}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('A private amount:');
    expect(alert.querySelector('mark')?.textContent).toBe('4,500');
    expect(screen.getByRole('button', { name: 'Approve and send' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Hide it' }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    const { text } = dispatch.mock.calls[0]![0] as { type: string; text: string };
    expect(dispatch.mock.calls[0]![0].type).toBe('EDIT_OUTBOUND');
    expect(checkOutbound(text, [money], { knownTags: ['[LANDLORD]'] }).ok).toBe(true);
  });
});
