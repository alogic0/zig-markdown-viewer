'use strict';

function benchmarkFixtures() {
  const prose = 'This reference explains how to open a document, read a section, and use the editor to revise the source. ';
  const paragraph = prose.repeat(15).trimEnd() + '\n\n';
  const body = 'Paragraph with **bold text** and an inline `code` example for editor integration.\n\n' + paragraph.repeat(6);
  const section = n => '## Section ' + String(n).padStart(4, '0') + '\n\n' + body;
  // These strings are ASCII, so each character contributes one input byte.
  const targetBytes = 5_000_000;
  const count = Math.floor(targetBytes / section(1).length);
  const sections = Array.from({ length: count }, (_, index) => section(index + 1)).join('');
  const remaining = targetBytes - sections.length;
  const prose5mb = sections + prose.repeat(Math.ceil(remaining / prose.length)).slice(0, remaining);
  if (new TextEncoder().encode(prose5mb).length !== targetBytes) throw Error('5 MB benchmark fixture changed size');
  return {
    empty: '',
    unicode: '# Привет 世界\n\nCafé 👩‍💻 Ελληνικά\n'.repeat(50),
    crlf: '# Heading\r\n\r\nText and `code`.\r\n'.repeat(50),
    math: '# Math\n\n$\\frac{a+b}{c}$ and $\\sqrt{x^2+y^2}$.\n'.repeat(100),
    long_line: '# Long\n\n' + 'word '.repeat(10000),
    large: '# Heading\n\nParagraph with **bold** and `code`.\n\n'.repeat(1000),
    prose_5mb: prose5mb,
  };
}

function benchmarkMedian(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

if (typeof module !== 'undefined') module.exports = { benchmarkFixtures, benchmarkMedian };
