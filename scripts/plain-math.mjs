// LaTeX إلى رموز عادية (التطبيق لا يعرض LaTeX): H₂O و Cu²⁺ و x² و √ و → … يُستعمل قبل نشر الحلول التدريبية.
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '(': '₍', ')': '₎' }
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ' }
const map = (s, t, wrap) => ([...s].every((c) => t[c]) ? [...s].map((c) => t[c]).join('') : wrap(s))
const SYM = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', approx: '≈', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', to: '→', rightarrow: '→', Rightarrow: '⇒', leftarrow: '←', leftrightarrow: '↔', rightleftharpoons: '⇌', longrightarrow: '→', uparrow: '↑', downarrow: '↓',
  infty: '∞', degree: '°', circ: '°', checkmark: '✓', surd: '√', angle: '∠', perp: '⊥', parallel: '∥', therefore: '∴', because: '∵', propto: '∝', sum: 'Σ', int: '∫', partial: '∂', nabla: '∇', in: '∈', cup: '∪', cap: '∩', emptyset: '∅', subset: '⊂', forall: '∀', exists: '∃',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', nu: 'ν', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', omega: 'ω', eta: 'η', zeta: 'ζ', chi: 'χ', psi: 'ψ',
  Delta: 'Δ', Gamma: 'Γ', Theta: 'Θ', Lambda: 'Λ', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω', Pi: 'Π', Psi: 'Ψ', ldots: '…', dots: '…', cdots: '⋯', quad: ' ', qquad: '  ', ',': ' ', ';': ' ', '!': '', ':': ' ', ' ': ' ',
}
export function plainMath(text) {
  let s = String(text ?? '')
  const inner = (m) => {
    let t = m
    for (let i = 0; i < 4; i++) {
      t = t
        .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|textbf|textit|mbox)\s*\{([^{}]*)\}/g, '$1')
        .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => `${/^[\w.]+$/.test(a) ? a : `(${a})`}/${/^[\w.]+$/.test(b) ? b : `(${b})`}`)
        .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, '$1√($2)')
        .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, a) => (/^\w+$/.test(a) ? `√${a}` : `√(${a})`))
        .replace(/\\(?:xrightarrow|xleftarrow)\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g, (_, a) => (a.trim() ? ` —${a.trim()}→ ` : ' → '))
        .replace(/\\overrightarrow\s*\{([^{}]*)\}|\\vec\s*\{([^{}]*)\}/g, (_, a, b) => `${a ?? b}⃗`)
        .replace(/\\(?:overline|bar)\s*\{([^{}]*)\}/g, '$1̅')
        .replace(/\\(?:hat|widehat)\s*\{([^{}]*)\}/g, '$1̂')
        // حالات المادة في الكيمياء: SO_{2(g)} ← SO₂(g)، و _{(aq)} ← (aq)
        .replace(/_\{(\d*)\(\s*(g|l|s|aq)\s*\)\}/g, (_, d, st) => `${map(d, SUB, (x) => x)}(${st})`)
        .replace(/_\{([^{}]*)\}/g, (_, a) => map(a, SUB, (x) => `_(${x})`))
        .replace(/\^\{([^{}]*)\}/g, (_, a) => (a === '\\circ' || a === 'o' ? '°' : map(a, SUP, (x) => `^(${x})`)))
    }
    return t
      .replace(/\^\\circ/g, '°')
      .replace(/_([0-9])/g, (_, a) => SUB[a])
      .replace(/\^([0-9n+-])/g, (_, a) => SUP[a])
      .replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*([()[\]|.]|\\[{}])?/g, (_, d) => (d === '.' || !d ? '' : d.replace('\\', '')))
      .replace(/\\([A-Za-z]+|[,;!: ])/g, (all, n) => SYM[n] ?? (/^[A-Za-z]+$/.test(n) ? n : ''))
      .replace(/\\\{|\\\}/g, (b) => b[1])
      .replace(/[{}]/g, '')
      .replace(/ {2,}/g, ' ')
  }
  s = s
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => inner(m))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => inner(m))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => inner(m))
    .replace(/\$([^$\n]+?)\$/g, (_, m) => inner(m))
  // أوامر بقيت خارج علامات $
  if (/\\[A-Za-z]+/.test(s)) s = s.replace(/\\(?:text|mathrm|frac|sqrt|times|rightarrow|checkmark|circ|xrightarrow|Delta|alpha|beta|theta|lambda|mu|pi|omega|Omega|cdot|approx|le|ge|leq|geq|neq|rightleftharpoons)\b[^\n]*/g, (m) => inner(m))
  return s
}
