import { useEffect } from 'react';
import { useSocial, fetchVisits, fetchMail } from './store';
import { HeartIcon, MailIcon } from '../../components/Icons';

interface Props {
  notify: (msg: string) => void;
  openSheet: (id: string) => void;
}

/** 首页小角标：有未读脚印或未领明信片时提示（可选插槽）。 */
export function VisitBadge({ notify: _notify, openSheet }: Props) {
  void _notify;
  const unreadVisits = useSocial((s) => s.unreadVisits);
  const unreadMail = useSocial((s) => s.unreadMail);

  useEffect(() => {
    void fetchVisits();
    void fetchMail();
  }, []);

  if (unreadVisits === 0 && unreadMail === 0) return null;

  const total = unreadVisits + unreadMail;
  const parts: string[] = [];
  if (unreadVisits > 0) parts.push(`${unreadVisits} 条新脚印`);
  if (unreadMail > 0) parts.push(`${unreadMail} 张未领明信片`);

  return (
    <button
      className="cz-social-badge"
      onClick={() => openSheet('social')}
      aria-label={`社交：${parts.join('，')}`}
      title={`社交：${parts.join('，')}`}
    >
      <span className="cz-social-badge-icons">
        <HeartIcon size={13} />
        <MailIcon size={13} />
      </span>
      <b>{total}</b>
    </button>
  );
}
