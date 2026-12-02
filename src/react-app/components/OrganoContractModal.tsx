import { X, FileText, Printer, CheckCircle2 } from 'lucide-react';

export const ORGANO_CONTRACT_VERSION = 'v1.0-2026';

interface OrganoContractModalProps {
  open: boolean;
  onClose: () => void;
  onAccept?: () => void;
}

export default function OrganoContractModal({
  open,
  onClose,
  onAccept,
}: OrganoContractModalProps) {
  if (!open) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-3xl bg-white border border-[#E5E5E5] shadow-2xl flex flex-col max-h-[90vh]">
        {/* Cabeçalho */}
        <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[#1F361D] shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
                Grupo Organo Conecta • Versão {ORGANO_CONTRACT_VERSION}
              </p>
              <h2 className="text-base font-semibold text-[#1A1A1A] truncate">
                Contrato de Adesão e Participação
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="organo-btn-outline px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5"
              title="Imprimir ou salvar em PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Imprimir / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
              aria-label="Fechar contrato"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Conteúdo Integral do Contrato */}
        <div className="p-6 sm:p-8 overflow-y-auto text-xs text-[#333333] leading-relaxed space-y-5">
          <div className="text-center space-y-1">
            <h3 className="text-lg font-bold text-[#1A1A1A] uppercase tracking-wide">
              CONTRATO DE ADESÃO E PARTICIPAÇÃO
            </h3>
            <p className="text-xs uppercase tracking-[0.18em] text-[#6F8241] font-semibold">
              GRUPO ORGANO CONECTA
            </p>
          </div>

          <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4 space-y-1 text-xs">
            <p><strong>EMPRESA:</strong> Grupo Organo Treinamentos</p>
            <p><strong>CNPJ:</strong> 40.262.505/0001-49</p>
            <p><strong>Endereço:</strong> Av. Buenos Aires, 710, Santa Rosa/RS</p>
            <p><strong>Canal oficial:</strong> organoconecta@gmail.com</p>
          </div>

          <p>
            Pelo presente instrumento, de um lado, <strong>GRUPO ORGANO TREINAMENTOS</strong>, inscrita no CNPJ sob nº <strong>40.262.505/0001-49</strong>, responsável pela operação do programa identificado pela marca comercial <strong>GRUPO ORGANO CONECTA</strong>, com endereço na Av. Buenos Aires, 710, Santa Rosa/RS, doravante denominada <strong>EMPRESA</strong>; e, de outro lado, a pessoa física que realiza seu cadastro na plataforma, doravante denominada <strong>PARTICIPANTE</strong>, estabelecem as seguintes condições:
          </p>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">1. OBJETO DO CONTRATO</h4>
            <p>1.1. Este contrato estabelece as condições gerais de participação no Grupo Organo Conecta, programa destinado à comercialização de produtos, relacionamento entre revendedores e distribuição de remunerações decorrentes de operações comerciais elegíveis.</p>
            <p>1.2. O PARTICIPANTE atuará de forma independente, sem vínculo empregatício, societário ou representação legal da EMPRESA.</p>
            <p>1.3. A participação não garante renda, ganhos mínimos ou resultados financeiros.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">2. CADASTRO E ADESÃO</h4>
            <p>2.1. Para ingressar no Grupo Organo Conecta, o interessado deverá realizar seu cadastro e adquirir o kit inicial disponibilizado pela EMPRESA, conforme as condições comerciais vigentes no momento da adesão.</p>
            <p>2.2. O kit será composto pelos produtos escolhidos entre as opções disponíveis no momento da compra.</p>
            <p>2.3. O frete, quando houver, será de responsabilidade do comprador e informado no momento da aquisição.</p>
            <p>2.4. O cadastro será liberado após a confirmação do pagamento.</p>
            <p>2.5. Cada pessoa poderá possuir apenas um cadastro no Grupo Organo Conecta.</p>
            <p>2.6. A participação é permitida exclusivamente a pessoas maiores de 18 anos.</p>
            <p>2.7. O PARTICIPANTE deverá fornecer informações verdadeiras e manter seus dados atualizados.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">3. INDICAÇÃO E VÍNCULO DE REDE</h4>
            <p>3.1. O ingresso poderá ocorrer por meio de um link de indicação disponibilizado por outro PARTICIPANTE.</p>
            <p>3.2. O indicador será vinculado ao novo cadastro após a confirmação do primeiro pedido, tornando-se o responsável pela indicação dentro da estrutura de relacionamento.</p>
            <p>3.3. Após a confirmação, o vínculo de indicação não poderá ser alterado livremente, salvo em situações excepcionais avaliadas pela EMPRESA.</p>
            <p>3.4. Não existe exclusividade territorial. O PARTICIPANTE poderá atuar em qualquer cidade ou região.</p>
            <p>3.5. O PARTICIPANTE poderá comercializar produtos de outras marcas, desde que essa atividade não prejudique a imagem ou os interesses legítimos do Grupo Organo Conecta.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">4. PRODUTOS E COMERCIALIZAÇÃO</h4>
            <p>4.1. Os produtos serão disponibilizados conforme o catálogo, os preços e as condições comerciais vigentes.</p>
            <p>4.2. A EMPRESA poderá incluir, substituir ou descontinuar produtos, bem como atualizar preços e condições comerciais, mediante comunicação aos PARTICIPANTES.</p>
            <p>4.3. O preço sugerido de revenda poderá ser informado pela EMPRESA, mas o PARTICIPANTE poderá estabelecer seu próprio preço de venda, respeitada a legislação aplicável.</p>
            <p>4.4. As condições específicas de comercialização, remuneração, campanhas e bonificações serão divulgadas em documentos e comunicados comerciais próprios, que complementarão este contrato.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">5. INDICAÇÃO E REMUNERAÇÃO</h4>
            <p>5.1. O PARTICIPANTE poderá receber remunerações decorrentes da indicação de novos participantes e de operações comerciais realizadas por meio da estrutura do Grupo Organo Conecta, conforme as políticas comerciais vigentes.</p>
            <p>5.2. As condições, critérios de elegibilidade, valores, prazos e formas de apuração das remunerações serão definidos nas políticas comerciais e regras operacionais disponibilizadas pela EMPRESA.</p>
            <p>5.3. As remunerações dependerão de operações comerciais efetivamente realizadas e confirmadas, não sendo devida remuneração exclusivamente pelo simples recrutamento ou cadastramento de pessoas.</p>
            <p>5.4. Operações canceladas, devolvidas, fraudulentas ou estornadas poderão gerar o ajuste ou a reversão das remunerações correspondentes, observada a legislação aplicável.</p>
            <p>5.5. A EMPRESA poderá atualizar as políticas comerciais mediante comunicação prévia, respeitando direitos já adquiridos e operações confirmadas.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">6. ATIVIDADE DO PARTICIPANTE</h4>
            <p>6.1. O PARTICIPANTE deverá observar os critérios de atividade estabelecidos nas políticas comerciais vigentes para ter direito às remunerações e benefícios condicionados à atividade.</p>
            <p>6.2. A ausência de atividade poderá suspender temporariamente o recebimento de determinadas remunerações e benefícios, conforme as regras comerciais aplicáveis.</p>
            <p>6.3. A inatividade não implica, por si só, o cancelamento do cadastro.</p>
            <p>6.4. O PARTICIPANTE poderá continuar adquirindo produtos e realizando indicações, observadas as condições vigentes.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">7. CARTEIRAS VIRTUAIS E SAQUES</h4>
            <p>7.1. A plataforma disponibilizará carteiras virtuais para acompanhamento das movimentações financeiras do PARTICIPANTE.</p>
            <p>7.2. Os saldos e respectivos históricos poderão ser consultados no escritório virtual do Grupo Organo Conecta.</p>
            <p>7.3. Os valores estarão sujeitos aos prazos de liberação, validação e disponibilidade estabelecidos nas políticas operacionais.</p>
            <p>7.4. O PARTICIPANTE poderá solicitar a transferência dos valores disponíveis para uma conta bancária de sua titularidade, observados os procedimentos de identificação e validação.</p>
            <p>7.5. Os saques estarão sujeitos aos limites mínimos, prazos e demais condições operacionais informados pela EMPRESA.</p>
            <p>7.6. Valores sujeitos a bloqueio, análise, estorno ou que não possuam natureza sacável não serão considerados disponíveis para transferência.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">8. PLANO DE CARREIRA E PREMIAÇÕES</h4>
            <p>8.1. O Grupo Organo Conecta poderá disponibilizar um plano de carreira com níveis de reconhecimento e premiações, conforme os critérios divulgados pela EMPRESA.</p>
            <p>8.2. As condições para atingir cada nível, a pontuação, os benefícios e as premiações serão descritos em regulamento próprio.</p>
            <p>8.3. A concessão de premiações dependerá da verificação dos requisitos e da validação pela EMPRESA.</p>
            <p>8.4. Quando aplicável, o PARTICIPANTE deverá solicitar formalmente a premiação após atingir os requisitos correspondentes.</p>
            <p>8.5. Após a solicitação e validação, a EMPRESA terá o prazo de até 60 (sessenta) dias para realizar a entrega da premiação, observadas as condições específicas do regulamento.</p>
            <p>8.6. As premiações em produtos, bens ou bônus estarão sujeitas às condições de utilização e entrega informadas no respectivo regulamento.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">9. CANCELAMENTO E DIREITO DE ARREPENDIMENTO</h4>
            <p>9.1. O PARTICIPANTE poderá solicitar seu desligamento do Grupo Organo Conecta a qualquer momento, por meio dos canais oficiais de atendimento.</p>
            <p>9.2. Nas compras realizadas fora do estabelecimento comercial, será respeitado o prazo legal de arrependimento de sete dias, contado conforme a legislação de proteção ao consumidor.</p>
            <p>9.3. Em caso de cancelamento dentro do prazo legal, serão observadas as regras aplicáveis de restituição dos valores pagos.</p>
            <p>9.4. Comissões relacionadas a operações canceladas, devolvidas ou estornadas poderão ser revertidas, observadas as regras legais aplicáveis.</p>
            <p>9.5. O encerramento da participação não elimina automaticamente obrigações financeiras ou direitos já constituídos. Eventuais saldos serão analisados individualmente conforme sua origem, disponibilidade e legislação aplicável.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">10. CONDUTA E RESPONSABILIDADES</h4>
            <p>10.1. O PARTICIPANTE compromete-se a agir com ética, transparência e respeito aos consumidores, demais participantes e à imagem do Grupo Organo Conecta.</p>
            <p>10.2. É proibido:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Divulgar informações falsas sobre produtos, remunerações ou premiações;</li>
              <li>Prometer ganhos garantidos ou resultados financeiros certos;</li>
              <li>Apresentar resultados individuais como garantia de resultado para outras pessoas;</li>
              <li>Praticar fraude, manipulação de cadastros ou operações fictícias;</li>
              <li>Utilizar a marca de maneira que prejudique a imagem da EMPRESA;</li>
              <li>Fazer afirmações sobre propriedades, benefícios ou efeitos dos produtos sem respaldo e autorização para tanto.</li>
            </ul>
            <p>10.3. O PARTICIPANTE poderá divulgar sua experiência e seus resultados reais, desde que não induza terceiros ao erro ou prometa resultados que não possam ser garantidos.</p>
            <p>10.4. A EMPRESA poderá suspender ou excluir PARTICIPANTES que pratiquem fraude, abuso ou descumpram as regras deste contrato, assegurada a análise da situação e a observância dos direitos legais.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">11. USO DA MARCA</h4>
            <p>11.1. O PARTICIPANTE poderá utilizar o nome, logotipo e materiais oficiais do Grupo Organo Conecta em suas divulgações, desde que respeite as orientações fornecidas pela EMPRESA.</p>
            <p>11.2. É proibido alterar a identidade visual, criar comunicações que aparentem ser oficiais sem autorização ou utilizar a marca para finalidades ilícitas.</p>
            <p>11.3. A autorização de uso da marca poderá ser suspensa em caso de descumprimento das regras.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">12. PROTEÇÃO DE DADOS E PRIVACIDADE</h4>
            <p>12.1. Os dados pessoais do PARTICIPANTE serão tratados para fins de cadastro, identificação, operação da plataforma, processamento de compras e pagamentos, cálculo de remunerações, atendimento e cumprimento de obrigações legais.</p>
            <p>12.2. O tratamento de dados deverá observar a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018).</p>
            <p>12.3. O acesso às informações dos integrantes da rede deverá respeitar as permissões de cada perfil e limitar-se ao necessário para a atividade desempenhada.</p>
            <p>12.4. O PARTICIPANTE poderá solicitar informações sobre o tratamento de seus dados por meio dos canais oficiais de atendimento.</p>
            <p>12.5. O envio de comunicações promocionais por e-mail, WhatsApp ou SMS deverá permitir a solicitação de interrupção dessas mensagens, sem prejudicar comunicações operacionais necessárias.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">13. ALTERAÇÕES DAS REGRAS</h4>
            <p>13.1. A EMPRESA poderá atualizar as regras comerciais, os produtos, os preços, a plataforma e os procedimentos operacionais, mediante comunicação prévia aos PARTICIPANTES.</p>
            <p>13.2. As alterações não poderão retirar direitos já adquiridos em relação a operações confirmadas, observada a legislação aplicável.</p>
            <p>13.3. As políticas comerciais e regulamentos específicos poderão ser atualizados independentemente da alteração deste contrato, desde que respeitados os direitos dos PARTICIPANTES e as exigências legais.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">14. COMUNICAÇÃO E ATENDIMENTO</h4>
            <p>14.1. O canal oficial de contato do Grupo Organo Conecta será: <strong>organoconecta@gmail.com</strong>.</p>
            <p>14.2. Dúvidas, solicitações, reclamações, pedidos de cancelamento e demais comunicações poderão ser encaminhados por esse endereço ou pelos demais canais oficiais disponibilizados pela EMPRESA.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">15. DISPOSIÇÕES GERAIS E FORO</h4>
            <p>15.1. O presente contrato estabelece as condições gerais de participação no Grupo Organo Conecta.</p>
            <p>15.2. A eventual tolerância quanto ao descumprimento de alguma disposição não representará renúncia de direitos.</p>
            <p>15.3. Caso alguma cláusula seja considerada inválida, as demais permanecerão válidas, na medida permitida pela legislação.</p>
            <p>15.4. Fica assegurado ao PARTICIPANTE o acesso aos órgãos de defesa do consumidor e ao Poder Judiciário, quando aplicável.</p>
            <p>15.5. Eventual foro será definido conforme as regras legais de competência, respeitando especialmente os direitos do consumidor.</p>
          </section>

          <section className="space-y-1.5">
            <h4 className="font-bold text-[#1F361D] uppercase">16. ACEITE ELETRÔNICO E VALIDADE DO CONTRATO</h4>
            <p>16.1. A adesão ao presente contrato será realizada integralmente por meio eletrônico, durante o processo de cadastro na plataforma do Grupo Organo Conecta.</p>
            <p>16.2. Antes de concluir o cadastro, o PARTICIPANTE terá acesso ao conteúdo integral deste contrato e deverá manifestar sua concordância por meio da seleção do botão “Li e concordo com os termos”.</p>
            <p>16.3. Ao selecionar o botão de aceite, o PARTICIPANTE declara que leu, compreendeu e concorda com as condições estabelecidas neste contrato e com os regulamentos e políticas aplicáveis disponibilizados pela EMPRESA.</p>
            <p>16.4. O aceite eletrônico produzirá efeitos como manifestação de vontade e concordância com este instrumento, dispensando assinatura manuscrita, sem prejuízo dos requisitos legais aplicáveis.</p>
            <p>16.5. A plataforma deverá registrar e armazenar as informações necessárias para comprovar o aceite, incluindo identificação do PARTICIPANTE, data e horário da confirmação, versão do contrato aceita e demais registros técnicos disponíveis.</p>
            <p>16.6. O PARTICIPANTE poderá consultar o contrato aceito por meio da plataforma ou solicitar uma cópia pelo canal oficial de atendimento.</p>
          </section>

          <div className="pt-4 border-t border-[#E5E5E5] text-center text-[11px] text-[#555555] space-y-0.5">
            <p className="font-bold text-[#1A1A1A]">GRUPO ORGANO TREINAMENTOS</p>
            <p>CNPJ 40.262.505/0001-49 • Marca comercial: Grupo Organo Conecta</p>
            <p>Av. Buenos Aires, 710 – Santa Rosa/RS • Canal oficial: organoconecta@gmail.com</p>
          </div>
        </div>

        {/* Rodapé com botão de aceite */}
        <div className="px-6 py-4 border-t border-[#E5E5E5] bg-[#FAF9F6] flex flex-col sm:flex-row items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto organo-btn-outline px-5 py-2.5 text-xs uppercase tracking-wider"
          >
            Fechar
          </button>
          {onAccept && (
            <button
              type="button"
              onClick={() => {
                onAccept();
                onClose();
              }}
              className="w-full sm:w-auto organo-btn-forest px-6 py-2.5 text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Li e concordo com os termos</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
