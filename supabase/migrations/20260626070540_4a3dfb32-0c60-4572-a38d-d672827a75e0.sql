
CREATE TYPE public.app_role AS ENUM ('admin','contractor','general_contractor','architect_engineer','supplier','developer','designer','homeowner');
CREATE TYPE public.membership_tier AS ENUM ('free','pro','elite');
CREATE TYPE public.verification_status AS ENUM ('unverified','pending','verified','rejected');

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT, avatar_url TEXT, headline TEXT, city TEXT, state TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT ON public.profiles TO anon;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Profiles public read" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Profiles owner update" ON public.profiles FOR UPDATE USING (auth.uid()=id) WITH CHECK (auth.uid()=id);
CREATE POLICY "Profiles owner insert" ON public.profiles FOR INSERT WITH CHECK (auth.uid()=id);

CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "User views own roles" ON public.user_roles FOR SELECT USING (auth.uid()=user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)
$$;

CREATE TABLE public.trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  description TEXT, sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.trades TO anon, authenticated;
GRANT ALL ON public.trades TO service_role;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Trades public" ON public.trades FOR SELECT USING (true);

INSERT INTO public.trades (slug,name,sort_order) VALUES
 ('foundation','Foundation',1),('framing','Framing',2),('roofing','Roofing',3),
 ('electrical','Electrical',4),('plumbing','Plumbing',5),('hvac','HVAC',6),
 ('concrete','Concrete',7),('masonry','Masonry',8),('drywall','Drywall',9),
 ('painting','Painting',10),('flooring','Flooring',11),('tile','Tile',12),
 ('carpentry','Carpentry',13),('windows-doors','Windows & Doors',14),
 ('insulation','Insulation',15),('landscaping','Landscaping',16),
 ('solar','Solar',17),('demolition','Demolition',18),('excavation','Excavation',19),
 ('general-contractor','General Contractor',20),('architect','Architect',21),('engineer','Engineer',22);

CREATE TABLE public.contractor_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  company_name TEXT NOT NULL,
  tagline TEXT, about TEXT, logo_url TEXT, cover_url TEXT,
  website TEXT, phone TEXT, email TEXT,
  city TEXT, state TEXT DEFAULT 'CA',
  service_areas TEXT[],
  license_number TEXT, license_state TEXT,
  insurance_verified BOOLEAN DEFAULT FALSE, bonded BOOLEAN DEFAULT FALSE,
  year_founded INT, team_size TEXT,
  instagram TEXT, facebook TEXT, linkedin TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'unverified',
  membership_tier public.membership_tier NOT NULL DEFAULT 'free',
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_contractor_city ON public.contractor_profiles(city);
CREATE INDEX idx_contractor_state ON public.contractor_profiles(state);
GRANT SELECT ON public.contractor_profiles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contractor_profiles TO authenticated;
GRANT ALL ON public.contractor_profiles TO service_role;
ALTER TABLE public.contractor_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Contractor public read" ON public.contractor_profiles FOR SELECT USING (true);
CREATE POLICY "Contractor owner all" ON public.contractor_profiles FOR ALL USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
CREATE POLICY "Contractor admin all" ON public.contractor_profiles FOR ALL USING (public.has_role(auth.uid(),'admin'));

CREATE TABLE public.contractor_trades (
  contractor_id UUID NOT NULL REFERENCES public.contractor_profiles(id) ON DELETE CASCADE,
  trade_id UUID NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  PRIMARY KEY(contractor_id, trade_id)
);
GRANT SELECT ON public.contractor_trades TO anon, authenticated;
GRANT INSERT, DELETE ON public.contractor_trades TO authenticated;
GRANT ALL ON public.contractor_trades TO service_role;
ALTER TABLE public.contractor_trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Contractor trades public" ON public.contractor_trades FOR SELECT USING (true);
CREATE POLICY "Owner manages contractor trades" ON public.contractor_trades FOR ALL
  USING (EXISTS(SELECT 1 FROM public.contractor_profiles cp WHERE cp.id=contractor_id AND cp.user_id=auth.uid()))
  WITH CHECK (EXISTS(SELECT 1 FROM public.contractor_profiles cp WHERE cp.id=contractor_id AND cp.user_id=auth.uid()));

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path=public AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END; $$;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_contractor_updated BEFORE UPDATE ON public.contractor_profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)),
    NEW.raw_user_meta_data->>'avatar_url');
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, COALESCE((NEW.raw_user_meta_data->>'role')::public.app_role, 'contractor'::public.app_role))
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END; $$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
