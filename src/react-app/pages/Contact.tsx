import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Mail, Phone, Send, CheckCircle2 } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import { supabase } from '@/react-app/lib/supabase';
import { fetchOrganoMlmConfig } from '@/react-app/lib/organoRules';

export default function Contact() {
  const [supportEmail, setSupportEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    fetchOrganoMlmConfig()
      .then((cfg) => {
        setSupportEmail(cfg.settings.support_email || '');
        setWhatsapp(cfg.settings.whatsapp_number || '');
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) {
      toast.error('Preencha nome, e-mail e mensagem.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('organo_contact_messages').insert({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        subject: subject.trim() || null,
        message: message.trim(),
      });

      if (error) throw new Error(error.message);

      // Dispara envio de e-mail para o endereço de suporte configurado no Admin (padrão weider.p4d1@gmail.com)
      try {
        await fetch('/api/organo/contact-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim(),
            subject: subject.trim(),
            message: message.trim(),
          }),
        });
      } catch {
        // mensagem já foi salva com segurança no Supabase
      }

      setSent(true);
      setName('');
      setEmail('');
      setPhone('');
      setSubject('');
      setMessage('');
      toast.success('Mensagem enviada com sucesso! Retornaremos em breve.');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao enviar mensagem.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StoreLayout>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="text-center mb-12 space-y-2">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Fale Conosco
          </p>
          <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A]">Contato</h1>
          <p className="text-sm text-[#767676]">
            Dúvidas sobre produtos, pedidos ou sobre a rede Organo Conecta? Envie sua mensagem.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
          {/* Canais diretos */}
          <div className="space-y-6 text-xs text-[#4A4A4A]">
            <div className="border-b border-[#EFEFEF] pb-5 space-y-2">
              <div className="inline-flex items-center gap-2 text-[#1F361D] font-semibold">
                <Mail className="w-4 h-4" />
                <span>E-mail</span>
              </div>
              <p>{supportEmail || 'weider.p4d1@gmail.com'}</p>
            </div>

            <div className="border-b border-[#EFEFEF] pb-5 space-y-2">
              <div className="inline-flex items-center gap-2 text-[#1F361D] font-semibold">
                <Phone className="w-4 h-4" />
                <span>WhatsApp</span>
              </div>
              <a
                href={(() => {
                  const d = (whatsapp || '').replace(/\D/g, '');
                  const full = d.length === 10 || d.length === 11 ? `55${d}` : d;
                  const msg = encodeURIComponent('Olá! Preciso de suporte na plataforma Grupo Organo.');
                  return full ? `https://wa.me/${full}?text=${msg}` : `https://wa.me/?text=${msg}`;
                })()}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#1F361D] hover:underline font-medium block"
              >
                {whatsapp || 'Iniciar conversa de suporte no WhatsApp'}
              </a>
            </div>

            <p className="text-[11px] text-[#767676] leading-relaxed">
              Nosso atendimento responde de segunda a sexta-feira, em horário comercial.
            </p>
          </div>

          {/* Formulário salvo no Supabase */}
          <div className="md:col-span-2">
            {sent ? (
              <div className="p-8 bg-[#FAF9F6] border border-[#E5E5E5] text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-[#1F361D] mx-auto" />
                <h2 className="text-lg font-medium text-[#1A1A1A]">Mensagem recebida!</h2>
                <p className="text-xs text-[#767676]">
                  Sua mensagem foi registrada em nosso sistema. Em breve nossa equipe entrará em contato.
                </p>
                <button
                  type="button"
                  onClick={() => setSent(false)}
                  className="organo-btn-outline px-5 py-2 text-xs mt-2"
                >
                  Enviar outra mensagem
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Nome *</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="organo-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">E-mail *</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="organo-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Telefone / WhatsApp</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="organo-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Assunto</label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Ex: Dúvida sobre pedido"
                      className="organo-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Mensagem *</label>
                  <textarea
                    rows={5}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="organo-input"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="organo-btn-primary px-8 py-3 text-xs uppercase tracking-wider inline-flex items-center gap-2"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Enviando...' : 'Enviar Mensagem'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </StoreLayout>
  );
}
