import { useAppearance } from './Appearance';
import './school-identity.css';

const artwork = {
  crest: { width: 128, height: 128, alt: '武汉大学校徽' },
  name: { width: 192, height: 56, alt: '武汉大学' },
  signature: { width: 528, height: 166, alt: '武汉大学 · Wuhan University' },
  motto: { width: 288, height: 164, alt: '武汉大学校训：自强、弘毅、求是、拓新' },
};

export function SchoolIdentity({ variant, className, decorative = false }: {
  variant: keyof typeof artwork;
  className?: string;
  decorative?: boolean;
}) {
  const { resolved } = useAppearance();
  const { alt, ...dimensions } = artwork[variant];
  return <img
    className={className}
    src={`/whu-identity/${variant}${resolved === 'dark' ? '-white' : ''}.png`}
    alt={decorative ? '' : alt}
    {...dimensions}
  />;
}
