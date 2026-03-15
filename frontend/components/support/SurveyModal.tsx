'use client';

import { useState } from 'react';
import { Star, X } from 'lucide-react';

interface SurveyModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
}

export function SurveyModal({ isOpen, onClose, ticketId }: SurveyModalProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!rating) return;
    
    setIsSubmitting(true);
    try {
      await fetch(`/api/v1/support/tickets/${ticketId}/survey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment }),
      });
      setSubmitted(true);
    } catch (error) {
      console.error('Failed to submit survey:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setRating(null);
    setComment('');
    setSubmitted(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020714]/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#2b4675] bg-[#0b1733] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold uppercase tracking-[0.12em] text-slate-200">
            {submitted ? 'Thank You!' : 'How was your support experience?'}
          </h2>
          <button
            onClick={handleClose}
            className="rounded-md p-1 text-slate-400 hover:bg-[#1a3254] hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        {!submitted ? (
          <>
            <p className="mt-2 text-sm text-slate-400">
              Your feedback helps us improve our support quality.
            </p>
            
            <div className="mt-4 flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className="focus:outline-none"
                >
                  <Star
                    size={32}
                    className={`transition-colors ${
                      rating && n <= rating
                        ? 'fill-yellow-400 text-yellow-400'
                        : 'text-slate-600 hover:text-slate-400'
                    }`}
                  />
                </button>
              ))}
            </div>

            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Any feedback? (optional)"
              className="mt-4 w-full min-h-[80px] rounded-md border border-[#325180] bg-[#0f2247] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-md border border-[#355687] bg-[#102349] px-4 py-2 text-sm font-semibold text-slate-200"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!rating || isSubmitting}
                className="rounded-md bg-[#2a7fff] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {isSubmitting ? 'Submitting...' : 'Submit'}
              </button>
            </div>
          </>
        ) : (
          <div className="mt-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20">
              <Star size={24} className="fill-emerald-400 text-emerald-400" />
            </div>
            <p className="text-sm text-slate-300">Thank you for your feedback!</p>
            <p className="mt-1 text-xs text-slate-500">We appreciate your time in helping us improve.</p>
          </div>
        )}
      </div>
    </div>
  );
}
