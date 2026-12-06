const ADJECTIVES = `amber azure bold brave bright brisk calm candid clever cobalt coral cosmic crisp curious dapper daring
dawn deep eager early easy electric ember fair fancy fast fern fiery fleet fluent frosty gentle
giddy gilded glad golden grand green happy hardy hazel hidden honest humble icy indigo ivory jade
jolly keen kind lilac little lively lucky lunar mellow merry mighty misty modern neat nimble noble
ochre olive opal orange pale patient plucky polar proud quick quiet rapid rare ready regal rosy
royal ruby rustic safe salty sandy scarlet serene sharp shiny silent silver simple sleek smooth snowy
solar sonic spry steady stellar sunny swift tawny tidal tidy topaz tranquil true velvet vivid warm
wild windy wise witty woven young zesty zippy
bonny breezy cheery dusky fresh lofty mossy sunlit`.split(/\s+/);

const NOUNS = `anchor apple arch aurora badger banksia basil beacon bell birch bloom bluebell breeze brook butterfly cactus
canyon cedar cliff cloud clover comet coral cove crane creek dahlia delta dingo dolphin dune eagle
echo emu falcon feather fern ferry fig finch fjord flame forest fox galah garden gecko glacier
harbour harp hawk heron hill island ivy jetty kelp kestrel kite koala lagoon lantern lark leaf
lily lotus lyre magpie maple meadow meteor mint monarch moon moss nebula nectar oak ocean orbit
orchid otter owl palm parrot pebble pelican penguin pine planet plum possum prism quokka quill rain
reef ridge river robin rocket sail shell sparrow spruce star stone summit swan tide tulip valley
wattle wave willow wombat wren
acacia bilby cockatoo eucalypt kookaburra platypus wallaby waratah lorikeet numbat pearl`.split(/\s+/);

// Both lists hold exactly 128 words, so `byte & 127` picks uniformly (21 bits per passphrase).
const pick = (list: string[], byte: number) => list[byte & 127]!;

export function newPassphrase(): string {
  const [a, b, c] = crypto.getRandomValues(new Uint8Array(3));
  return `${pick(ADJECTIVES, a!)}-${pick(NOUNS, b!)}-${pick(NOUNS, c!)}`;
}

export const normalizePassphrase = (s: string) =>
  s.toLowerCase().trim().split(/[^a-z]+/).filter(Boolean).join("-");

export const WORDS = { adjectives: ADJECTIVES, nouns: NOUNS };
