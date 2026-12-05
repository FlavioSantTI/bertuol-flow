import React, { useState, useMemo } from 'react';
import {
  X,
  TrendingUp,
  Users,
  Smartphone,
  Search,
  Filter,
  Printer,
  ShieldCheck,
  CheckCircle,
  Activity,
  Send,
  Copy,
  Check,
  Sparkles,
  Phone,
  Building2,
  Bell,
  Clock,
} from 'lucide-react';
import {
  SupabasePatient,
  formatPatientInviteMessage,
  TENANT_ID_PARAISO,
  resolveClinicTenantUuid,
} from '../services/supabaseService';
import { formatPhoneDisplay } from '../services/dataService';

interface PatientRolloutReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  patients: SupabasePatient[];
}

export const PatientRolloutReportModal: React.FC<PatientRolloutReportModalProps> = ({
  isOpen,
  onClose,
  patients,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending'>('all');
  const [unitFilter, setUnitFilter] = useState<'all' | 'palmas' | 'paraiso'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  // Filtrar pacientes (sempre antes de qualquer return condicional para respeitar Rules of Hooks)
  const filteredPatients = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return patients.filter((p) => {
      const name = (p.name || '').toLowerCase();
      const phone = (p.mobile_phone || '').replace(/\D/g, '');
      const doc = (p.document_id || '').replace(/\D/g, '');
      const searchDigits = q.replace(/\D/g, '');

      const matchesSearch =
        !q ||
        name.includes(q) ||
        phone.includes(searchDigits || q) ||
        doc.includes(searchDigits || q);

      const status = p.app_access_status || (p.is_active === false ? 'blocked' : 'pending_activation');
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && status === 'active') ||
        (statusFilter === 'pending' && status !== 'active');

      const resolvedTenant = resolveClinicTenantUuid(p.tenant_id);
      const isParaiso = resolvedTenant === TENANT_ID_PARAISO;
      const matchesUnit =
        unitFilter === 'all' ||
        (unitFilter === 'palmas' && !isParaiso) ||
        (unitFilter === 'paraiso' && isParaiso);

      return matchesSearch && matchesStatus && matchesUnit;
    });
  }, [patients, searchTerm, statusFilter, unitFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPatients = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredPatients.slice(start, start + pageSize);
  }, [filteredPatients, safePage]);

  if (!isOpen) return null;

  // Estatísticas de Implantação
  const totalPatients = patients.length;
  const activePatients = patients.filter(
    (p) => (p.app_access_status || (p.is_active === false ? 'blocked' : 'pending_activation')) === 'active'
  ).length;
  const pendingPatients = totalPatients - activePatients;
  const adoptionPercentage = totalPatients > 0 ? Math.round((activePatients / totalPatients) * 100) : 0;

  // Palmas vs Paraíso
  const paraisoCount = patients.filter((p) => resolveClinicTenantUuid(p.tenant_id) === TENANT_ID_PARAISO).length;
  const palmasCount = totalPatients - paraisoCount;

  const handleCopyInvite = (p: SupabasePatient) => {
    const token = p.activation_token || 'BERTUOL2026';
    const text = formatPatientInviteMessage(p, { token });
    navigator.clipboard.writeText(text);
    setCopiedId(p.id);
    setFeedbackMessage(null);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleWhatsAppInvite = (p: SupabasePatient) => {
    const phone = (p.mobile_phone || '').replace(/\D/g, '');
    if (!phone) {
      setFeedbackMessage(`O paciente ${p.name} não possui número de WhatsApp cadastrado.`);
      setTimeout(() => setFeedbackMessage(null), 4000);
      return;
    }
    const token = p.activation_token || 'BERTUOL2026';
    const text = formatPatientInviteMessage(p, { token });
    const cleanPhone = phone.startsWith('55') ? phone : `55${phone}`;
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-[2px] animate-in fade-in duration-200 print:relative print:p-0 print:bg-white print:z-0">
      <div
        className="bg-white w-full max-w-5xl max-h-[92vh] rounded-2xl shadow-xl flex flex-col overflow-hidden border border-slate-200 print:max-h-none print:shadow-none print:border-none print:w-full"
        role="dialog"
        aria-modal="true"
      >
        {/* Header - Hidden in Print */}
        <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200/80 text-[#147A80] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 leading-tight">
                Relatório de Implantação e Acessos — Campanha de Lançamento do App
              </h2>
              <p className="text-xs text-slate-500">
                Acompanhamento de adoção do Portal do Paciente, convites e engajamento da base
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              title="Imprimir Relatório"
              className="flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-slate-500" />
              <span className="hidden sm:inline">Imprimir / PDF</span>
            </button>

            <button
              onClick={onClose}
              aria-label="Fechar relatório"
              className="flex items-center justify-center w-9 h-9 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PRINT ONLY HEADER */}
        <div className="hidden print:block text-center border-b-2 border-slate-200 pb-4 mb-6">
          <h1 className="text-xl font-bold text-slate-900">Relatório Oficial de Lançamento — App do Paciente</h1>
          <p className="text-xs text-slate-500 font-medium">Bertuol Odontologia Avançada · Gerado em {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR')}</p>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#F8FAFC]/40">
          {feedbackMessage && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-center justify-between gap-3 print:hidden">
              <span>{feedbackMessage}</span>
              <button
                type="button"
                onClick={() => setFeedbackMessage(null)}
                className="text-amber-700 hover:text-amber-900 cursor-pointer"
                aria-label="Fechar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Campaign Banner / Callout */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-teal-900 to-[#0f5c61] text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm print:hidden">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-800/80 text-teal-200 text-[11px] font-semibold">
                <Sparkles className="w-3 h-3" />
                <span>Campanha de Lançamento Oficial</span>
              </div>
              <h3 className="text-sm sm:text-base font-semibold">Impulsione a adesão ao App Exclusivo do Paciente</h3>
              <p className="text-xs text-teal-100 max-w-2xl">
                Envie o convite de primeiro acesso direto no WhatsApp dos pacientes para que possam acompanhar tratamentos, agendamentos, pontos do Clube Sorriso e notificações em tempo real.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs font-medium tabular-nums">
                {activePatients} de {totalPatients} ativados ({adoptionPercentage}%)
              </span>
            </div>
          </div>

          {/* Grid de Estatísticas */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Taxa de Adoção do App</span>
                <CheckCircle className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2.5">
                <span className="text-2xl sm:text-3xl font-semibold text-slate-900 leading-none tabular-nums">{adoptionPercentage}%</span>
                <p className="text-xs text-slate-500 mt-1">{activePatients} pacientes com senha ativa</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Total na Base</span>
                <Users className="w-4 h-4 text-[#147A80]" />
              </div>
              <div className="mt-2.5">
                <span className="text-2xl sm:text-3xl font-semibold text-slate-900 leading-none tabular-nums">{totalPatients}</span>
                <p className="text-xs text-slate-500 mt-1">Palmas ({palmasCount}) · Paraíso ({paraisoCount})</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Acessos Ativados</span>
                <ShieldCheck className="w-4 h-4 text-[#147A80]" />
              </div>
              <div className="mt-2.5">
                <span className="text-2xl sm:text-3xl font-semibold text-slate-900 leading-none tabular-nums">{activePatients}</span>
                <p className="text-xs text-slate-500 mt-1">Contas validadas</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Pendentes de Convite</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2.5">
                <span className="text-2xl sm:text-3xl font-semibold text-slate-900 leading-none tabular-nums">{pendingPatients}</span>
                <p className="text-xs text-slate-500 mt-1">Aguardando ativação</p>
              </div>
            </div>
          </div>

          {/* Filter & Search Bar - Hidden in Print */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 print:hidden">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Buscar paciente por nome, WhatsApp ou CPF..."
                className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-[#147A80] text-slate-800"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | 'active' | 'pending');
                  setCurrentPage(1);
                }}
                className="h-10 bg-white border border-slate-200 rounded-lg text-sm px-3 focus:outline-none focus:ring-2 focus:ring-[#147A80] font-medium text-slate-800"
              >
                <option value="all">Todos os Status</option>
                <option value="active">Apenas Ativos (Acessaram)</option>
                <option value="pending">Apenas Pendentes</option>
              </select>

              <select
                value={unitFilter}
                onChange={(e) => {
                  setUnitFilter(e.target.value as 'all' | 'palmas' | 'paraiso');
                  setCurrentPage(1);
                }}
                className="h-10 bg-white border border-slate-200 rounded-lg text-sm px-3 focus:outline-none focus:ring-2 focus:ring-[#147A80] font-medium text-slate-800"
              >
                <option value="all">Todas as Unidades</option>
                <option value="palmas">Palmas</option>
                <option value="paraiso">Paraíso do Tocantins</option>
              </select>
            </div>
          </div>

          {/* Patients Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Relação de Pacientes e Status no App</span>
              <span className="text-xs font-medium text-[#147A80] tabular-nums">
                {filteredPatients.length.toLocaleString('pt-BR')} pacientes encontrados
                {totalPages > 1 ? ` · Página ${safePage} de ${totalPages}` : ''}
              </span>
            </div>

            {filteredPatients.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-xs font-medium">
                Nenhum paciente encontrado com os filtros selecionados.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto w-full">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                        <th className="p-3.5">Paciente & Contato</th>
                        <th className="p-3.5">Convênio</th>
                        <th className="p-3.5">Status de Acesso</th>
                        <th className="p-3.5 text-right print:hidden">Ações da Campanha</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {paginatedPatients.map((p) => {
                        const status = p.app_access_status || (p.is_active === false ? 'blocked' : 'pending_activation');
                        const isActive = status === 'active';
                        const phoneFormatted = formatPhoneDisplay(p.mobile_phone);
                        const isCopied = copiedId === p.id;

                        return (
                          <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                            <td className="p-3.5">
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                <Phone className="w-3 h-3 text-slate-400" />
                                <span>{phoneFormatted || 'Não informado'}</span>
                                {p.document_id && <span className="text-slate-400">· CPF: {p.document_id}</span>}
                              </div>
                            </td>
                            <td className="p-3.5">
                              <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium text-[11px]">
                                {p.insurance_plan_name || 'Particular'}
                              </span>
                            </td>
                            <td className="p-3.5">
                              {isActive ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                  <CheckCircle className="w-3 h-3 text-emerald-600" />
                                  <span>Ativo no App</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold">
                                  <Clock className="w-3 h-3 text-amber-600" />
                                  <span>Pendente de Ativação</span>
                                </span>
                              )}
                            </td>
                            <td className="p-3.5 text-right print:hidden">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => handleCopyInvite(p)}
                                  title="Copiar link de convite"
                                  className="flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
                                >
                                  {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                                  <span>{isCopied ? 'Copiado' : 'Link'}</span>
                                </button>

                                <button
                                  onClick={() => handleWhatsAppInvite(p)}
                                  title="Enviar convite via WhatsApp"
                                  className="flex items-center gap-1 px-3 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors shadow-sm cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {totalPages > 1 && (
                  <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex items-center justify-between gap-2 print:hidden">
                    <span className="text-xs text-slate-500 tabular-nums">
                      Exibindo {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredPatients.length)} de {filteredPatients.length.toLocaleString('pt-BR')}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="px-3 h-8 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Anterior
                      </button>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="px-3 h-8 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Próxima
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3 print:hidden">
          <p className="text-xs text-slate-500">
            Campanha de Implantação do App do Paciente · Bertuol Odontologia
          </p>
          <button
            onClick={onClose}
            className="h-10 px-5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs sm:text-sm transition-colors cursor-pointer shrink-0"
          >
            Fechar Relatório
          </button>
        </div>
      </div>
    </div>
  );
};
