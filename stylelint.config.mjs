// Stylelint — Fase 0 de lints. Cobre os arquivos .css do projeto
// (hoje: src/styles.css). Os estilos inline dos componentes Angular
// (`styles: [...]`) não são alcançados pelo Stylelint sem parser
// customizado — limitação registrada; a identidade visual continua
// protegida pelo E2E de layout/CSP e pelo sintético.
export default {
  extends: ['stylelint-config-standard'],
};
