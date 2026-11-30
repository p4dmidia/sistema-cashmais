interface OrganoLogoProps {
  variant?: 'header' | 'full' | 'horizontal';
  className?: string;
  color?: 'dark' | 'light';
}

/**
 * Logotipo vetorial Grupo Organo / Organo Conecta
 * Fiel ao emblema botânico minimalista de 6 pétalas dos prints oficiais.
 */
export default function OrganoLogo({
  variant = 'header',
  className = '',
  color = 'dark',
}: OrganoLogoProps) {
  const strokeColor = color === 'light' ? '#FFFFFF' : '#1F361D';
  const textColor = color === 'light' ? 'text-white' : 'text-[#1A1A1A]';
  const subColor = color === 'light' ? 'text-white/75' : 'text-[#6F8241]';

  const emblem = (sizeClass: string) => (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={sizeClass}
      aria-hidden="true"
    >
      {/* 6 pétalas botânicas entrelaçadas em traço fino */}
      <g stroke={strokeColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 6 C26 16, 26 26, 32 32 C38 26, 38 16, 32 6 Z" />
        <path d="M32 58 C26 48, 26 38, 32 32 C38 38, 38 48, 32 58 Z" />
        <path d="M9.5 19 C15.5 29, 24 32, 32 32 C29.5 24, 21 17.5, 9.5 19 Z" />
        <path d="M54.5 45 C48.5 35, 40 32, 32 32 C34.5 40, 43 46.5, 54.5 45 Z" />
        <path d="M54.5 19 C43 17.5, 34.5 24, 32 32 C40 32, 48.5 29, 54.5 19 Z" />
        <path d="M9.5 45 C21 46.5, 29.5 40, 32 32 C24 32, 15.5 35, 9.5 45 Z" />
        <circle cx="32" cy="32" r="2.2" fill={strokeColor} />
      </g>
    </svg>
  );

  if (variant === 'horizontal') {
    return (
      <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
        {emblem('w-8 h-8 shrink-0')}
        <div className="flex flex-col leading-none">
          <span className={`text-[9px] font-medium tracking-[0.22em] uppercase ${subColor}`}>
            Grupo
          </span>
          <span className={`text-[15px] font-semibold tracking-[0.16em] uppercase ${textColor}`}>
            ORGANO
          </span>
        </div>
      </div>
    );
  }

  if (variant === 'full') {
    return (
      <div className={`inline-flex flex-col items-center select-none ${className}`}>
        {emblem('w-12 h-12 mb-1.5')}
        <span className={`text-[10px] font-medium tracking-[0.26em] uppercase ${subColor}`}>
          Grupo
        </span>
        <span className={`text-xl font-semibold tracking-[0.2em] uppercase leading-tight ${textColor}`}>
          ORGANO
        </span>
        <span className={`text-[10px] font-medium tracking-[0.24em] uppercase mt-0.5 ${subColor}`}>
          CONECTA
        </span>
      </div>
    );
  }

  // Default: 'header' — exatamente proporcional ao centro do header dos prints
  return (
    <div className={`inline-flex flex-col items-center select-none leading-none ${className}`}>
      {emblem('w-7 h-7 mb-0.5')}
      <span className={`text-[7px] font-medium tracking-[0.18em] -mb-0.5 ${subColor}`}>
        Grupo
      </span>
      <span className={`text-[11px] font-bold tracking-[0.14em] uppercase ${textColor}`}>
        ORGANO
      </span>
    </div>
  );
}
