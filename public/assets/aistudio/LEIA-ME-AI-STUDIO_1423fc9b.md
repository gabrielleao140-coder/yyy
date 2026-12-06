# Turno Caótico — código para Google AI Studio

Este pacote contém o código completo, os modelos 3D, a imagem do menu e os sons.
Usa plugins públicos e carrega os modelos da própria pasta, sem depender dos caminhos de mídia do Lovable.

## Usar no AI Studio
1. Extraia este ZIP.
2. No modo de criação de apps do Google AI Studio, importe os arquivos se essa opção estiver disponível na sua conta. Coloque o conteúdo da pasta turno-caotico na raiz, com package.json na raiz.
3. Envie o texto de PROMPT-AI-STUDIO.txt ao assistente do AI Studio.
4. Se a interface só aceitar anexos de conversa, anexar o ZIP não instala automaticamente o jogo: o assistente precisará recriar os arquivos ou você precisará usar uma opção de importação disponível na sua conta. Preserve os arquivos binários em public/models, public/audio e src/assets.

Não foi feita uma importação real na sua conta do AI Studio; as opções de importação da interface não estão garantidas.

## Rodar no computador
Requer Node.js 22.12 ou mais recente e npm.
```sh
npm install
npm run dev
```
Abra http://localhost:3000.

## Produção
```sh
npm run build
npm start
```

## Testes
```sh
npm test -- --maxWorkers=2
```

## Observações
- Não precisa de chave Gemini: o jogo não usa geração por IA.
- Salas online usam PeerJS, dependem de rede e WebRTC e não foram verificadas neste pacote.
- Os créditos dos modelos e sons acompanham suas pastas.
- Não contém senhas, dependências instaladas nem arquivos de repositório.
