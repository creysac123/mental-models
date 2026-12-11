import { describe, expect, test } from 'bun:test';
import { contextReason, contextReasonEs } from '@/lib/royale/context-filter';

describe('questions that need their lesson', () => {
  test.each([
    'Using the table above: a manager switches a salesperson from a flat salary to base plus commission. What changes?',
    'On the workshop card, what is the complete combined cost of the plan with the main fee?',
    'In card A, what is D’s complete wait?',
    'Which prediction follows for the projection-kit offers?',
    'For this changed schedule, which continuation gives the greatest future net?',
    'The changed-cost table contains compatible counts at a higher quote. What follows?',
    'Use TRANSFER. What is C’s observed success fraction among all its recorded inspections?',
    'Offered deposit five and fee four, what does the incumbent choose initially against NoDevice?',
    'In the explorer, switching to chronic dosing moves the same dose from benefit toward harm. Why?',
    'Under the original common-quote objective, which choice maximizes the buyer’s surplus?',
    'Which difference in the MAIN denominators drives the two distinct recorded mixtures?',
  ])('flags: %s', (q) => {
    expect(contextReason(q)).not.toBeNull();
  });

  test.each([
    'A strategy wins $1 on 90% of tries and loses $20 on the other 10%. Over 100 tries, where does it finish?',
    'Trader A wins 80% of her bets; Trader B wins only 20% of his. Which one is more profitable over a year?',
    'This is an example of a provocation made by which technique?',
    'A lineage shows sudden change in the fossil record. In punctuated equilibrium, what does sudden actually mean?',
    'What is the difference between an extrinsic and an intrinsic incentive?',
    'In the chessboard-and-rice story, why does the second half of the board hold vastly more rice than the first half?',
    'Putting it all together: a SaaS company pays its support team on tickets closed per day. What goes wrong?',
    'A team agrees that attendees will get lost. Which bias is at work?',
    'What does P(A|B) mean when the test is positive?',
    'Practitioners often bet half-Kelly rather than full Kelly. Why?',
  ])('keeps: %s', (q) => {
    expect(contextReason(q)).toBeNull();
  });

  test('number answers with no numbers in the question come from the lesson', () => {
    const points = ['Five score points.', 'Seventeen score points.', 'Twelve score points.'];
    expect(contextReason('What is the observed guidance advantage within the low band?', points)).toBe('numbers-elsewhere');
    expect(contextReason('In the critical second-generation distribution, which count has the greatest probability?', ['Zero.', 'One.', 'Two.', 'Three.'])).toBe(
      'numbers-elsewhere',
    );
    // The question carries its own data…
    expect(contextReason('A positive cube edge is halved. What is its new volume as a fraction of the original?', ['One half.', 'One quarter.', 'One eighth.'])).toBeNull();
    expect(contextReason('As N grows large, what fraction of candidates should you only look at?', ['1/e, about 37%', '1/2', '1/3'])).toBeNull();
    expect(contextReason('A bat and a ball cost $1.10 in total. How much is the ball?', ['$0.10', '$0.05', '$1.00'])).toBeNull();
    // …or the answers aren't numbers ("One that…" is a pronoun), or they're conceptual percentages.
    expect(contextReason('What is a DIRECT mechanism?', ['One that simply asks each player to report', 'One that lets players signal', 'One with no rules at all.'])).toBeNull();
    expect(contextReason('How efficient can a perfect, frictionless heat engine be?', ['Less than 100%', '100%', 'It depends on the build', '50%'])).toBeNull();
    expect(contextReasonEs('¿Cuál es la ventaja observada dentro de la banda baja?', ['Cinco puntos.', 'Diecisiete puntos.', 'Doce puntos.'])).toBe('numbers-elsewhere');
    expect(contextReasonEs('¿Qué es un mecanismo directo?', ['Uno que pide a cada jugador su tipo', 'Uno sin reglas', 'Una subasta'])).toBeNull();
  });

  test('Spanish fallback catches the same shapes', () => {
    expect(contextReasonEs('Usando la tabla de arriba, ¿qué cambia?')).not.toBeNull();
    expect(contextReasonEs('En la tarjeta A, ¿cuál es la espera de D?')).not.toBeNull();
    expect(contextReasonEs('¿Qué se deduce del umbral indicado?')).not.toBeNull();
    expect(contextReasonEs('¿Por qué la aversión a la pérdida hace que rechacemos apuestas justas?')).toBeNull();
    expect(contextReasonEs('La empresa A gana el 80% de sus apuestas y la empresa B el 20%. ¿Cuál es más rentable?')).toBeNull();
  });
});
