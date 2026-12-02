interface OrganoLogoProps {
  variant?: 'header' | 'full' | 'horizontal';
  className?: string;
  color?: 'dark' | 'light';
}

/**
 * Logotipo oficial Grupo Organo (PNG com fundo transparente).
 */
export default function OrganoLogo({
  variant = 'header',
  className = '',
  color = 'dark',
}: OrganoLogoProps) {
  const filterClass = color === 'light' ? 'brightness-0 invert' : '';

  if (variant === 'full') {
    return (
      <div className={`inline-flex flex-col items-center select-none ${className}`}>
        <img
          src="/organo-logo.png"
          alt="Grupo Organo"
          className={`h-20 w-auto object-contain ${filterClass}`}
        />
      </div>
    );
  }

  if (variant === 'horizontal') {
    return (
      <div className={`inline-flex items-center select-none ${className}`}>
        <img
          src="/organo-logo.png"
          alt="Grupo Organo"
          className={`h-9 w-auto object-contain ${filterClass}`}
        />
      </div>
    );
  }

  // Default: 'header' — centralizado no cabeçalho principal da loja
  return (
    <div className={`inline-flex items-center justify-center select-none ${className}`}>
      <img
        src="/organo-logo.png"
        alt="Grupo Organo"
        className={`h-12 sm:h-14 w-auto object-contain ${filterClass}`}
      />
    </div>
  );
}
