import type { LanguageMode } from '../domain/types';

interface BilingualTextProps {
  en: string;
  ur?: string;
  languageMode: LanguageMode;
  className?: string;
}

export function BilingualText({
  en,
  ur,
  languageMode,
  className,
}: BilingualTextProps) {
  return (
    <span className={className}>
      {en}
      {languageMode === 'en-ur' && ur ? (
        <span lang="ur" dir="rtl" className="urdu-subtitle">
          {ur}
        </span>
      ) : null}
    </span>
  );
}
