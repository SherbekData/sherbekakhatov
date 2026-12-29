import { Header } from '@/components/header';
import { Tour } from '@/components/tour/tour';
import { Rooms } from '@/components/rooms';
import { Restaurant } from '@/components/restaurant';
import { Garden } from '@/components/garden';
import { Amenities } from '@/components/amenities';
import { Gallery } from '@/components/gallery';
import { Testimonials } from '@/components/testimonials';
import { WeatherWidget } from '@/components/WeatherWidget';
import { Contact } from '@/components/contact';
import { Footer } from '@/components/footer';
import { PremiumScrollEffects } from '@/components/PremiumScrollEffects';
import BeSearchForm from '@/components/beForms/beSearchForm';

// Birinchi ekran dekabr–fevralda qishki manzara bilan ochiladi. Sahifa kuniga bir marta
// qayta yig'iladi, shuning uchun fasl o'zi almashadi
export const revalidate = 86400;
const isWinterSeason = () => [11, 0, 1].includes(new Date().getMonth());

export default function Home() {
  return (
    <main className="min-h-screen">
      <PremiumScrollEffects />
      <Header />
      <Tour isWinterSeason={isWinterSeason()} />
      <Rooms />
      <Restaurant />
      <Garden />
      <Amenities />
      <Gallery />
      <Testimonials />
      <WeatherWidget />
      <Contact />
      <Footer />
      <BeSearchForm />
    </main>
  );
}
