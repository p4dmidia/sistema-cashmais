import { Users, ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';

interface PreferenceToggleProps {
  value: 'left' | 'right' | 'center' | 'auto';
  onChange: (value: 'left' | 'right' | 'center' | 'auto') => void;
  disabled?: boolean;
}

export default function PreferenceToggle({ value, onChange, disabled = false }: PreferenceToggleProps) {
  const options = [
    {
      value: 'auto' as const,
      label: 'Automático',
      description: 'Sistema balanceia automaticamente',
      icon: RotateCcw,
    },
    {
      value: 'left' as const,
      label: 'Perna Esquerda',
      description: 'Novos indicados vão para a esquerda',
      icon: ArrowLeft,
    },
    {
      value: 'center' as const,
      label: 'Centro',
      description: 'Novos indicados vão para o centro',
      icon: Users,
    },
    {
      value: 'right' as const,
      label: 'Perna Direita',
      description: 'Novos indicados vão para a direita',
      icon: ArrowRight,
    },
  ];

  return (
    <div>
      <div className="flex items-center mb-3">
        <Users className="w-4 h-4 text-[#1F361D] mr-2" />
        <h3 className="text-sm font-semibold text-[#1A1A1A]">
          Onde posicionar novos participantes da sua rede?
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {options.map((option) => {
          const Icon = option.icon;
          const isSelected = value === option.value;

          return (
            <button
              key={option.value}
              type="button"
              onClick={() => !disabled && onChange(option.value)}
              disabled={disabled}
              className={`p-4 border text-left transition-colors ${
                isSelected
                  ? 'bg-[#1F361D] border-[#1F361D] text-white'
                  : 'bg-white border-[#E5E5E5] text-[#1A1A1A] hover:border-[#1F361D]'
              } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <div className="flex items-center space-x-2.5 mb-1.5">
                <Icon className="w-4 h-4" />
                <h4 className="text-xs font-semibold">{option.label}</h4>
              </div>
              <p className={`text-[11px] ${isSelected ? 'text-white/80' : 'text-[#767676]'}`}>
                {option.description}
              </p>
            </button>
          );
        })}
      </div>

      <div className="mt-3 p-3 bg-[#FAF9F6] border border-[#E5E5E5]">
        <p className="text-[#555555] text-xs">
          <strong className="text-[#1F361D]">Matriz Ternária Organo Conecta:</strong> Cada posição possui 3 pernas (esquerda, centro e direita). Independentemente da perna ou nível onde o seu indicado cair, a comissão de indicação (R$ 80,00) é sempre sua!
        </p>
      </div>
    </div>
  );
}
