# ⚠️ Documentação desatualizada

**Nada nesta pasta descreve a versão atual do CDN-Sentinel.** São documentos de etapas anteriores, mantidos só como registro do processo. Vários pontos foram depois mudados no código ou corrigidos. Não use estes arquivos como referência técnica nem para avaliar o projeto.

A documentação vigente começa em [../README.md](../README.md) (índice da pasta `docs/`) e no [README principal](../../README.md).

| Pasta | Conteúdo | O que mudou desde então |
|---|---|---|
| [entrega-2/](entrega-2/) | Proposta, plano de apresentação, C4 em PlantUML, ADRs iniciais, checklist e PDF da Entrega II (06/11/2026). | A arquitetura planejada foi substituída: o watermark HMAC simples virou claim `CDNWM4` + QIM3, e a lista de cinco integrantes "a confirmar" virou a equipe de três descrita em [../11-responsabilidades.md](../11-responsabilidades.md). C4 e ADRs vigentes: [../02](../02-arquitetura.md) e [../06](../06-decisoes-arquiteturais.md). |
| [watermark-experimentos/](watermark-experimentos/) | Relatórios de experimentos com algoritmos de watermark (QIM2, espalhamento adaptativo, QIM3), validação e robustez. | Números vigentes: [../09-testes-e-resultados.md](../09-testes-e-resultados.md) e os JSON de [../benchmarks/](../benchmarks/). |
| [consolidacao-2026-11/](consolidacao-2026-11/) | Primeira consolidação da documentação (arquitetura, orquestração, Supabase, auditoria de 14/11/2026, revisão de UX). | Substituída pelos documentos numerados. Tinha imprecisões, como o limite de 100.000 clientes (o implementado é 5.000) e a política `nearest-healthy` como padrão (o padrão é `hybrid-latency-capacity`). |
| [relatorio-testes-frontend-2026-12-06/](relatorio-testes-frontend-2026-12-06/) | Relatório de testes exploratórios da interface, com capturas dos defeitos. | Os defeitos corrigidos têm teste em `tests/test_report_regressions.py`; a situação de cada item está em [../10-limitacoes-e-trabalhos-futuros.md](../10-limitacoes-e-trabalhos-futuros.md). |
