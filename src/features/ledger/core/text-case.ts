/**
 * One letter case for the names on screen. Banks write "MERCADO CENTRAL LTDA",
 * "mercado central" and "Mercado Central" for the same shop; the stored text is
 * never touched (the bank's description stays what the bank wrote), only how it
 * is shown.
 */

const CONNECTORS = new Set(
  'a ao aos as com da das de do dos e em na nas no nos o os ou para pela pelo por sem'.split(' '),
)

/** What stays in capitals though it could be read as a word. */
const ACRONYMS = new Set(
  (
    'IPVA IPTU IOF ITBI IR IRPF INSS DAE DAS GPS DOC TED SA ME MEI EPP EIRELI PJ PF VA VR VT ' +
    'CDI LCI LCA CRI CRA FII FIIS ETF ATM TV USA EUA UTI CEO ENEM SUS AWS IBM SESI SENAI SENAC UOL OLX ' +
    'NF ID RJ AM PA BA CE ES GO MA MG MS MT PB PE PI PR RN RO RR RS SC SE SP TO AC AL AP DF QR OI'
  ).split(' '),
)

const isUpper = (word: string) =>
  word !== word.toLocaleLowerCase('pt-BR') && word === word.toLocaleUpperCase('pt-BR')

const capitalized = (word: string) =>
  word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1).toLocaleLowerCase('pt-BR')

/** No vowel, or a known one: "CDB", "BTG", "IPVA". */
const isAcronym = (word: string) =>
  ACRONYMS.has(word) || (word.length > 1 && !/[AEIOUÀ-ÖØ-Ý]/.test(word))

/** Words of a text, as the parts between anything that is not a letter. */
const WORDS = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?/gu

/** Shorter shouted words in a text that is not all in capitals are taken for acronyms. */
const SHOUTED = 5

function wordCase(word: string, at: { shouting: boolean; first: boolean; last: boolean }): string {
  if (!isUpper(word)) return word
  const lower = word.toLocaleLowerCase('pt-BR')
  // In between it joins ("MARIA DA SILVA"); at an end it is a name ("DAS", the tax).
  if (word.length > 1 || at.shouting) {
    if (CONNECTORS.has(lower) && !at.first && !at.last) return lower
  }
  if (isAcronym(word)) return word
  return at.shouting || word.length >= SHOUTED ? capitalized(word) : word
}

/**
 * A transaction's name as shown: what is all in capitals gets the case of a
 * name ("PIX ENVIADO" → "Pix Enviado"), what is all in lower case a capital
 * first, and what someone wrote in both ("iFood", "Pix do João") stays.
 */
export function displayName(text: string): string {
  const letters = text.match(WORDS) ?? []
  if (letters.length === 0) return text
  if (text === text.toLocaleLowerCase('pt-BR')) {
    return text.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase('pt-BR'))
  }
  const shouting = isUpper(letters.join(''))
  let index = 0
  return text.replace(WORDS, (word) => {
    const at = { shouting, first: index === 0, last: index === letters.length - 1 }
    index += 1
    return wordCase(word, at)
  })
}

/** A person or a shop as shown: a capital in every word, whatever the bank sent. */
export function displayParty(text: string): string {
  return text === text.toLocaleLowerCase('pt-BR')
    ? displayName(text.toLocaleUpperCase('pt-BR'))
    : displayName(text)
}
