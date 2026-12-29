# Videos and credits

## Drawn videos

Cartoon, whiteboard, quiz, news, photo tour, sale and more. Your own server makes them with [FFmpeg](https://ffmpeg.org/download.html). They cost you only computer time. The Docker image already has FFmpeg.

Choose a template under **Publish**, **Videos**, say what it is about, and the platform writes the scenes, adds voice and captions, and can plan the post.

## AI films

3D cartoon, real people, product films and more. An AI service makes them and charges for each film. There are two ways:

| Way | Who pays the AI service |
|---|---|
| The workspace connects its own fal.ai, Google Gemini or ComfyUI under **Videos**, **Video AI** | The workspace. It needs no credits for the film |
| The workspace uses credits | You, the owner. Your customers pay you for the credits |

## Sell credits

1. Open **Developer**, **Payments**.
2. Enter your Stripe secret key. Customers pay with Stripe. Try it with a test key first.
3. Enter your fal.ai API key.
4. Open **Set prices**. Set the price of each template, the credit packs and the monthly plans.

One credit is worth about one US cent. Each new person gets 100 free credits once. Credits are held when a video starts, taken when it is ready, and given back when it fails.

Check that your prices are higher than what fal.ai charges you. Look at [their price list](https://fal.ai/pricing) from time to time.

## Voices and captions

| What | Free on your own server | Paid |
|---|---|---|
| Voice | Windows voices on a Windows server, or [Piper](https://github.com/OHF-Voice/piper1-gpl) with `PIPER` and `PIPER_VOICE` | OpenAI, fal.ai and others, with your own key |
| Captions from speech | [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with `WHISPER_MODEL` | OpenAI and others, with your own key |

Voices, music and AI services have their own terms. Check that you may use them in videos that you sell.
