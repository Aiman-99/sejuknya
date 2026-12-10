import { Fragment } from 'react';
import { Link } from 'react-router';
import { IS_ORDER_NO, splitOrderNumbers } from './orderLinks';

/** Answer text with preserved line breaks; order numbers link to the manager order page. */
export function AnswerText({ text, basePath = '/manager/orders' }: { text: string; basePath?: string }) {
  return (
    <div className="text-sm leading-6 whitespace-pre-wrap break-words text-slate-900">
      {splitOrderNumbers(text).map((part, i) =>
        IS_ORDER_NO.test(part) ? (
          <Link key={i} to={`${basePath}/${part}`} className="font-mono font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800">
            {part}
          </Link>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </div>
  );
}
