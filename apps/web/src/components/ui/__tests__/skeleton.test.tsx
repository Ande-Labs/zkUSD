import { render, screen } from '@/test/utils';
import { describe, expect, it } from 'vitest';
import {
  LoadingOverlay,
  Skeleton,
  SkeletonButton,
  SkeletonCard,
  SkeletonHeading,
  SkeletonText,
} from '../skeleton';

describe('Skeleton', () => {
  it('renders with animation class', () => {
    const { container } = render(<Skeleton />);
    expect(container.firstChild).toHaveClass('animate-pulse', 'bg-zinc-800');
  });

  it('applies custom className', () => {
    const { container } = render(<Skeleton className="h-10 w-full" />);
    expect(container.firstChild).toHaveClass('h-10', 'w-full');
  });
});

describe('SkeletonText', () => {
  it('renders with default dimensions', () => {
    const { container } = render(<SkeletonText />);
    expect(container.firstChild).toHaveClass('h-4', 'w-24');
  });

  it('applies custom className', () => {
    const { container } = render(<SkeletonText className="w-48" />);
    expect(container.firstChild).toHaveClass('w-48');
  });
});

describe('SkeletonHeading', () => {
  it('renders with default dimensions', () => {
    const { container } = render(<SkeletonHeading />);
    expect(container.firstChild).toHaveClass('h-8', 'w-48');
  });
});

describe('SkeletonCard', () => {
  it('renders card skeleton', () => {
    const { container } = render(<SkeletonCard />);
    expect(container.firstChild).toHaveClass('space-y-3');
    // Check for inner skeleton
    expect(container.querySelector('.h-32')).toBeInTheDocument();
  });
});

describe('SkeletonButton', () => {
  it('renders button skeleton', () => {
    const { container } = render(<SkeletonButton />);
    expect(container.firstChild).toHaveClass('h-10', 'w-full', 'rounded-lg');
  });
});

describe('LoadingOverlay', () => {
  it('renders spinner', () => {
    render(<LoadingOverlay />);
    const spinner = document.querySelector('svg.animate-spin');
    expect(spinner).toBeInTheDocument();
  });

  it('renders message when provided', () => {
    render(<LoadingOverlay message="Loading..." />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('does not render message when not provided', () => {
    const { container } = render(<LoadingOverlay />);
    expect(container.querySelector('p')).not.toBeInTheDocument();
  });

  it('has backdrop blur styling', () => {
    const { container } = render(<LoadingOverlay />);
    expect(container.firstChild).toHaveClass('backdrop-blur-sm');
  });
});
