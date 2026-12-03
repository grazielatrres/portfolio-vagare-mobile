# Vagare — Wiki do App

O **Vagare** é um aplicativo mobile (Android e iOS) para planejar viagens em um só lugar: roteiro por dia, calendário, orçamento com controle de gastos, previsão do tempo e informações práticas (voos e hospedagens), com funcionamento offline. Projeto de Portfólio de Engenharia de Software — Católica SC, linha **Aplicações Mobile** com backend próprio.

| | |
|---|---|
| **Backend** | [portfolio-vagare-backend](https://github.com/grazielatrres/portfolio-vagare-backend) · [Wiki da API](https://github.com/grazielatrres/portfolio-vagare-backend/wiki) |
| **Stack** | Expo 57, React Native 0.86, TypeScript, Expo Router, TanStack Query, SQLite |
| **Distribuição** | Google Play (produção e teste interno) e App Store Connect (App Store e TestFlight), via EAS Build + Submit |
| **Qualidade** | ESLint, TypeScript, Jest + Testing Library (cobertura ~55%), SonarCloud |
| **Monitoramento** | Sentry (erros, travamentos e tempo de carregamento das telas) |
| **Política de privacidade** | [portfolio-vagare-privacy-politcs.vercel.app](https://portfolio-vagare-privacy-politcs.vercel.app) |

## Páginas

1. [Requisitos e User Stories](Requisitos-e-User-Stories) — RF, RNF, regras de negócio, user stories e casos de uso
2. [Navegação](Navegacao) — mapa de telas e transições
3. [Fluxos de Uso](Fluxos-de-Uso) — os fluxos completos que o app entrega
4. [Arquitetura](Arquitetura) — camadas, modo offline e diagrama C4
5. [Decisões Técnicas](Decisoes-Tecnicas) — ADRs do app
6. [Instalação e Deploy](Instalacao-e-Deploy) — como instalar, rodar localmente e publicar
7. [Observabilidade e Qualidade](Observabilidade-e-Qualidade) — Sentry, testes e análise estática
8. [Guia de Contribuição](Guia-de-Contribuicao) — padrões e fluxo de branches
