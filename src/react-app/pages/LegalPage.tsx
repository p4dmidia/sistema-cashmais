import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { FileText, Shield, Printer, ArrowLeft } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import OrganoContractModal, {
  ORGANO_CONTRACT_VERSION,
} from '@/react-app/components/OrganoContractModal';

export default function LegalPage() {
  const location = useLocation();
  const isTerms = location.pathname.includes('termos');
  const [contractOpen, setContractOpen] = useState(false);

  return (
    <StoreLayout>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
        {/* Navegação rápida entre documentos */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5E5] pb-5">
          <div className="flex items-center gap-2">
            <Link
              to="/termos"
              className={`px-4 py-2 text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                isTerms
                  ? 'bg-[#1F361D] text-white border-[#1F361D]'
                  : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1F361D]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Termos de Uso</span>
            </Link>
            <Link
              to="/privacidade"
              className={`px-4 py-2 text-xs font-medium border transition-colors inline-flex items-center gap-1.5 ${
                !isTerms
                  ? 'bg-[#1F361D] text-white border-[#1F361D]'
                  : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1F361D]'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Política de Privacidade</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setContractOpen(true)}
              className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-[#1F361D]" />
              <span>Contrato de Adesão ({ORGANO_CONTRACT_VERSION})</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
              title="Imprimir ou salvar PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Imprimir</span>
            </button>
          </div>
        </div>

        {/* Cabeçalho do documento */}
        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#6F8241] font-semibold">
            Documentação Institucional • Grupo Organo Conecta
          </p>
          <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A]">
            {isTerms ? 'Termos de Uso' : 'Política de Privacidade (LGPD)'}
          </h1>
          <p className="text-xs text-[#767676]">
            Grupo Organo Treinamentos • CNPJ 40.262.505/0001-49 • Av. Buenos Aires, 710 — Santa Rosa/RS
          </p>
        </div>

        {/* Conteúdo */}
        <div className="bg-white border border-[#E5E5E5] p-6 sm:p-10 space-y-7 text-xs sm:text-[13px] text-[#333333] leading-relaxed">
          {isTerms ? (
            <>
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  1. Identificação e Aceitação
                </h2>
                <p>
                  Estes Termos de Uso regulam o acesso e a utilização da loja virtual e do escritório virtual da plataforma <strong>Grupo Organo Conecta</strong>, operada por <strong>GRUPO ORGANO TREINAMENTOS</strong>, inscrita no CNPJ sob nº <strong>40.262.505/0001-49</strong>, com sede na Av. Buenos Aires, 710, Santa Rosa/RS, canal oficial <strong>organoconecta@gmail.com</strong>.
                </p>
                <p>
                  Ao navegar no site, realizar compras ou efetuar cadastro como participante, o usuário declara ter lido, compreendido e concordado integralmente com estes Termos de Uso, com a Política de Privacidade e, no caso de participantes, com o Contrato de Adesão e Participação.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  2. Cadastro e Elegibilidade
                </h2>
                <p>
                  2.1. O cadastro como participante do Grupo Organo Conecta é permitido exclusivamente a pessoas físicas maiores de 18 (dezoito) anos, mediante fornecimento de informações verdadeiras, completas e atualizadas.
                </p>
                <p>
                  2.2. Cada pessoa física poderá manter apenas 1 (um) cadastro ativo vinculado ao seu CPF.
                </p>
                <p>
                  2.3. O usuário é integralmente responsável pela guarda e confidencialidade de suas credenciais de acesso (CPF e senha), bem como por todas as ações realizadas em sua conta.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  3. Loja Virtual, Pedidos, Pagamentos e Entregas
                </h2>
                <p>
                  3.1. Os produtos exibidos na plataforma estão sujeitos à disponibilidade de estoque, preços e condições comerciais vigentes no momento da finalização do pedido.
                </p>
                <p>
                  3.2. Os pagamentos são processados por meio de gateway parceiro (Mercado Pago), nas modalidades PIX e Cartão de Crédito. O pedido somente é confirmado e liberado após a aprovação do pagamento.
                </p>
                <p>
                  3.3. O frete, quando aplicável, é calculado no momento da compra via integração de transportadoras (Melhor Envio) conforme o CEP de destino, peso e dimensões dos itens, sendo de responsabilidade do comprador. Também poderá ser escolhida a opção gratuita de Retirada na Loja / Unidade em Santa Rosa/RS.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  4. Participação na Rede Organo Conecta
                </h2>
                <p>
                  4.1. O participante atua de forma 100% independente, sem qualquer vínculo empregatício, societário, de representação comercial exclusiva ou subordinação trabalhista com a EMPRESA.
                </p>
                <p>
                  4.2. A participação no programa não garante renda fixa, ganhos mínimos ou resultados financeiros certos. Todas as remunerações decorrem exclusivamente de operações comerciais efetivamente realizadas e confirmadas, conforme as regras vigentes.
                </p>
                <p>
                  4.3. O ingresso como participante requer a aquisição do kit inicial vigente (com escolha dos produtos elegíveis) e confirmação do pagamento. Após confirmado, o vínculo de indicação fica registrado na estrutura da rede.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  5. Ativação Mensal, Fechamento, Carteiras e Saques
                </h2>
                <p>
                  5.1. O participante deverá observar os critérios de ativação mensal divulgados no escritório virtual para fazer jus às comissões de rede e pontuação do mês correspondente.
                </p>
                <p>
                  5.2. O fechamento mensal consolida automaticamente os ganhos e pontos ao virar o mês, e os saldos aprovados são liberados para saque conforme o calendário operacional (liberação no dia 05 e solicitações de saque via PIX entre os dias 05 e 10 de cada mês, para conta de titularidade do participante).
                </p>
                <p>
                  5.3. Operações canceladas, devolvidas, estornadas ou identificadas como fraudulentas poderão resultar no estorno das comissões e pontos correspondentes.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  6. Plano de Carreira e Premiações
                </h2>
                <p>
                  6.1. As graduações e premiações do Plano de Carreira obedecem aos critérios de pontuação e regulamento vigentes no escritório virtual. Após solicitação formal e validação dos requisitos pela EMPRESA, o prazo para entrega da premiação é de até 60 (sessenta) dias.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  7. Direito de Arrependimento e Cancelamento
                </h2>
                <p>
                  7.1. Nas compras realizadas online, fica garantido o direito de arrependimento no prazo de 7 (sete) dias corridos a contar do recebimento do produto, conforme o Código de Defesa do Consumidor (Lei nº 8.078/1990).
                </p>
                <p>
                  7.2. O participante pode solicitar o cancelamento do seu cadastro a qualquer momento pelos canais oficiais de atendimento.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  8. Conduta, Ética e Propriedade Intelectual
                </h2>
                <p>
                  8.1. É expressamente proibido prometer ganhos garantidos, divulgar informações falsas sobre produtos ou remunerações, criar cadastros fictícios ou utilizar a marca Grupo Organo de forma não autorizada ou que prejudique sua reputação.
                </p>
                <p>
                  8.2. Todo o conteúdo do site (marca, logotipo, imagens, textos, layout e código) pertence ao Grupo Organo Treinamentos e é protegido pela legislação de propriedade intelectual.
                </p>
                <p>
                  8.3. O descumprimento destes Termos ou do Contrato de Adesão poderá ensejar advertência, suspensão ou encerramento da conta, respeitados os direitos legais aplicáveis.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  9. Alterações e Foro
                </h2>
                <p>
                  9.1. A EMPRESA poderá atualizar estes Termos de Uso mediante publicação da nova versão na plataforma, respeitando direitos já adquiridos em operações confirmadas.
                </p>
                <p>
                  9.2. Aplica-se a legislação brasileira, assegurado ao consumidor o foro previsto nas regras legais de competência.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  1. Compromisso com a Privacidade e LGPD
                </h2>
                <p>
                  A <strong>GRUPO ORGANO TREINAMENTOS</strong> (CNPJ <strong>40.262.505/0001-49</strong>, Av. Buenos Aires, 710, Santa Rosa/RS), operadora da plataforma <strong>Grupo Organo Conecta</strong>, respeita a sua privacidade e realiza o tratamento de dados pessoais em estrita conformidade com a <strong>Lei Geral de Proteção de Dados Pessoais — LGPD (Lei nº 13.709/2018)</strong>.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  2. Dados Pessoais Coletados
                </h2>
                <p>Coletamos apenas os dados estritamente necessários para a operação da loja e do escritório virtual:</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong>Dados cadastrais e de identificação:</strong> nome completo, CPF, e-mail, telefone/WhatsApp e senha (armazenada exclusivamente em formato criptografado/hash).</li>
                  <li><strong>Dados de entrega:</strong> CEP, logradouro, número, complemento, bairro, cidade e estado.</li>
                  <li><strong>Dados financeiros de repasse:</strong> chave PIX informada pelo participante para recebimento de saques.</li>
                  <li><strong>Dados de pedidos e relacionamento:</strong> histórico de compras, código de indicação, posição na rede, pontuação e comissões.</li>
                  <li><strong>Registros técnicos de segurança e aceite:</strong> data/hora de aceite eletrônico do contrato, versão aceita, navegador (user-agent) e cookies essenciais de sessão e carrinho.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  3. Finalidade e Base Legal do Tratamento
                </h2>
                <p>Utilizamos seus dados pessoais para:</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Processar compras, pagamentos, entregas e emissão de documentos fiscais (<em>execução de contrato e obrigação legal</em>);</li>
                  <li>Gerenciar sua conta no escritório virtual, estrutura de indicações, cálculo de comissões, pontuação e saques PIX (<em>execução de contrato</em>);</li>
                  <li>Prevenir fraudes, garantir a segurança da plataforma e comprovar o aceite eletrônico de contratos (<em>legítimo interesse e exercício regular de direitos</em>);</li>
                  <li>Prestar atendimento ao cliente e enviar avisos operacionais sobre pedidos e saques.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  4. Compartilhamento de Dados com Terceiros
                </h2>
                <p>
                  <strong>Nunca vendemos ou comercializamos seus dados pessoais.</strong> O compartilhamento ocorre somente quando necessário para viabilizar os serviços contratados:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong>Processamento de pagamentos:</strong> Mercado Pago (PIX e Cartão de Crédito);</li>
                  <li><strong>Cálculo de frete e logística:</strong> Melhor Envio e transportadoras parceiras (Correios, Jadlog, Azul Cargo, LATAM Cargo, etc.);</li>
                  <li><strong>Infraestrutura e armazenamento seguro:</strong> provedores de nuvem e banco de dados (Supabase e Vercel) com controle de acesso e criptografia;</li>
                  <li><strong>Autoridades públicas:</strong> apenas quando exigido por lei ou ordem judicial.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  5. Visibilidade de Dados na Rede
                </h2>
                <p>
                  Dentro do escritório virtual, o acesso às informações de integrantes da rede respeita as permissões de cada perfil e limita-se estritamente aos dados necessários para o acompanhamento da estrutura comercial.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  6. Cookies e Tecnologias Semelhantes
                </h2>
                <p>
                  Utilizamos cookies essenciais para manter seu carrinho de compras, lembrar o código de indicação durante a navegação e manter sua sessão autenticada com segurança. Você pode gerenciar ou limpar cookies nas configurações do seu navegador.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  7. Segurança e Retenção dos Dados
                </h2>
                <p>
                  Adotamos medidas técnicas e administrativas de segurança, incluindo criptografia em trânsito (HTTPS/TLS), hash irreversível de senhas, segregação de permissões (RLS) e logs de auditoria administrativa. Os dados são mantidos pelo período necessário ao cumprimento das finalidades descritas e de obrigações legais, fiscais e regulatórias.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  8. Seus Direitos como Titular (Art. 18 da LGPD)
                </h2>
                <p>Você pode solicitar a qualquer momento:</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Confirmação da existência de tratamento e acesso aos seus dados pessoais;</li>
                  <li>Correção de dados incompletos, inexatos ou desatualizados;</li>
                  <li>Anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade;</li>
                  <li>Revogação de consentimento para comunicações promocionais (e-mail, WhatsApp ou SMS), sem prejuízo de comunicações operacionais obrigatórias.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-sm font-bold text-[#1F361D] uppercase tracking-wide">
                  9. Canal Oficial de Contato e Privacidade
                </h2>
                <p>
                  Para dúvidas sobre esta Política de Privacidade ou solicitações relacionadas aos seus dados pessoais, entre em contato pelo canal oficial:{' '}
                  <a href="mailto:organoconecta@gmail.com" className="text-[#1F361D] font-semibold underline">
                    organoconecta@gmail.com
                  </a>{' '}
                  ou pela página de{' '}
                  <Link to="/contato" className="text-[#1F361D] font-semibold underline">
                    Contato
                  </Link>
                  .
                </p>
              </section>
            </>
          )}

          <div className="pt-6 border-t border-[#EFEFEF] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] text-[#767676]">
            <span>Última atualização: Dezembro de 2026 • Grupo Organo Treinamentos (CNPJ 40.262.505/0001-49)</span>
            <Link to="/" className="inline-flex items-center gap-1 text-[#1F361D] font-medium hover:underline">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar à Loja</span>
            </Link>
          </div>
        </div>
      </div>

      <OrganoContractModal open={contractOpen} onClose={() => setContractOpen(false)} />
    </StoreLayout>
  );
}
