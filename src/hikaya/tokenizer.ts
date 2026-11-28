import fs from 'node:fs';
import path from 'node:path';

export class HikayaTokenizer {
  tokenToId: Record<string, number>;
  idToToken: Map<number, string>;

  constructor() {
    this.tokenToId = {
      '<PAD>': 0,
      '<UNK>': 1,
      '<BOS>': 2,
      '<EOS>': 3,
    };
    this.idToToken = new Map<number, string>();
    this.rebuildReverseMap();
  }

  private rebuildReverseMap(): void {
    this.idToToken.clear();
    for (const [token, id] of Object.entries(this.tokenToId)) {
      this.idToToken.set(Number(id), token);
    }
  }

  splitText(text: string): string[] {
    return text.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
  }

  fit(texts: string[]): void {
    for (const text of texts) {
      for (const token of this.splitText(text)) {
        if (!(token in this.tokenToId)) {
          const tokenId = Object.keys(this.tokenToId).length;
          this.tokenToId[token] = tokenId;
          this.idToToken.set(tokenId, token);
        }
      }
    }
  }

  encode(text: string): number[] {
    const tokens = this.splitText(text);
    return tokens.map((token) => this.tokenToId[token] ?? 1);
  }

  decode(tokenIds: number[]): string {
    return tokenIds.map((id) => this.idToToken.get(id) ?? '<UNK>').join(' ');
  }

  load(filePath: string): void {
    const raw = fs.readFileSync(path.resolve(filePath), 'utf-8');
    this.tokenToId = JSON.parse(raw) as Record<string, number>;
    this.rebuildReverseMap();
  }
}
