import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { StatCard } from './StatCard';

const icon = <svg data-testid="icon" />;

describe('StatCard', () => {
  it('renders label and value', () => {
    render(<StatCard label="Episodes" value={12} icon={icon} />);
    expect(screen.getByText('Episodes')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('renders — when value is undefined', () => {
    render(<StatCard label="Referrals" icon={icon} />);
    expect(screen.getByText('–')).toBeInTheDocument();
  });

  it('shows shimmer skeleton when loading=true and hides value', () => {
    const { container } = render(<StatCard label="Test" value={5} icon={icon} loading />);
    expect(screen.queryByText('5')).not.toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('renders delta text when provided', () => {
    render(<StatCard label="Appts" value={8} icon={icon} delta="+2 this week" deltaPositive />);
    expect(screen.getByText('+2 this week')).toBeInTheDocument();
  });

  it('calls onClick when clicked', async () => {
    const handler = vi.fn();
    render(<StatCard label="Click me" value={1} icon={icon} onClick={handler} />);
    await userEvent.click(screen.getByRole('button'));
    expect(handler).toHaveBeenCalledOnce();
  });

  it('renders as a div when onClick is not provided', () => {
    render(<StatCard label="No click" value={3} icon={icon} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  // w5-b6 group 3c: the number sat under a full-height icon row (~118px card).
  // Compact: label and number stacked together, the icon beside them.
  it('stacks the label and number together, with the icon beside them', () => {
    render(<StatCard label="Compact" value={7} icon={icon} />);
    const label = screen.getByText('Compact');
    const value = screen.getByText('7');
    expect(label.parentElement).toBe(value.parentElement);
    expect(label.parentElement!.contains(screen.getByTestId('icon'))).toBe(false);
  });

  // Review of #233: a clickable card is a <button>, which may only hold inline
  // content; and in a narrow tile a long label or number must not run under the icon.
  it('holds only inline content when clickable, and keeps long text off the icon', () => {
    render(<StatCard label="Notifications" value={1234567} icon={icon} delta="+2" onClick={() => {}} />);
    const button = screen.getByRole('button');
    expect(button.querySelector('div, p')).toBeNull();
    expect(screen.getByText('Notifications').className).toMatch(/break-words/);
    expect(screen.getByText('1234567').className).toMatch(/\btruncate\b/);
  });
});

// Group 5 (from #233): a label that wraps to two lines pushed its number ~18px
// below the numbers beside it, because the text block was centred vertically.
// The label now sits at the top and the number at the bottom of a stretched
// column, so numbers line up across a row however the labels wrap.
describe('StatCard: numbers line up across a row (group 5)', () => {
  it('pins the label to the top and the number to the bottom of the card', () => {
    render(<StatCard label="Active Organisations" value={4} icon={icon} />);
    const column = screen.getByText('Active Organisations').parentElement!;
    expect(column.className).toMatch(/(^|\s)self-stretch(\s|$)/);
    expect(column.className).toMatch(/(^|\s)justify-between(\s|$)/);
    expect(column.className).toMatch(/(^|\s)flex-col(\s|$)/);
  });
});
