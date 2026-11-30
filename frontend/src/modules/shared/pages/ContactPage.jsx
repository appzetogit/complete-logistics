import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Phone, Mail, MapPin, Clock, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { SUPPORT_INFO } from '../content/supportInfo';
import api from '../../../shared/api/axiosInstance';

const EMPTY_FORM = { name: '', email: '', phone: '', subject: '', message: '', website: '' };

const ContactPage = () => {
    const navigate = useNavigate();
    const [form, setForm] = useState(EMPTY_FORM);
    const [submitting, setSubmitting] = useState(false);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!form.name.trim() || !form.message.trim()) {
            toast.error('Please enter your name and message.');
            return;
        }
        if (!form.email.trim() && !form.phone.trim()) {
            toast.error('Please add an email or phone so we can reach you.');
            return;
        }

        setSubmitting(true);
        try {
            await api.post('/contact/messages', {
                name: form.name.trim(),
                email: form.email.trim(),
                phone: form.phone.trim(),
                subject: form.subject.trim(),
                message: form.message.trim(),
                website: form.website, // honeypot
            });
            toast.success("Message sent! We'll get back to you soon.");
            setForm(EMPTY_FORM);
        } catch (error) {
            toast.error(error?.message || 'Could not send your message. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-gray-50 font-sans text-gray-900">
            {/* Header */}
            <div className="fixed top-0 left-0 right-0 bg-yellow-50/90 backdrop-blur-md z-50 border-b border-yellow-100/80 shadow-sm">
                <div className="max-w-6xl mx-auto px-6 h-16 flex items-center gap-4">
                    <button onClick={() => navigate(-1)} className="p-2 hover:bg-gray-100 rounded-full transition-all">
                        <ArrowLeft size={20} />
                    </button>
                    <span className="font-bold text-sm uppercase tracking-widest text-gray-800">Contact Us</span>
                </div>
            </div>

            {/* Hero Section */}
            <div className="bg-[#1a1a1a] text-white pt-32 pb-20 px-6">
                <div className="max-w-4xl mx-auto text-center">
                    <h1 className="text-5xl md:text-6xl font-black tracking-tight mb-6">
                        We're Here to <span className="text-[#FFB300]">Help</span>
                    </h1>
                    <p className="text-xl text-gray-400 leading-relaxed max-w-2xl mx-auto">
                        Got a question or need assistance? Reach out to our dedicated support team available 24/7.
                    </p>
                </div>
            </div>

            {/* Main Content */}
            <div className="max-w-5xl mx-auto px-6 py-20">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center text-center">
                        <div className="w-16 h-16 bg-yellow-50 rounded-2xl flex items-center justify-center mb-6">
                            <Phone className="text-[#FFB300]" size={32} />
                        </div>
                        <h3 className="text-2xl font-bold mb-4">Phone Support</h3>
                        <p className="text-gray-500 mb-6 leading-relaxed">
                            Call us anytime for immediate assistance with your rides or accounts.
                        </p>
                        <a href={`tel:${SUPPORT_INFO.phoneHref}`} className="text-3xl font-black text-[#1a1a1a] hover:text-[#FFB300] transition-colors">
                            {SUPPORT_INFO.phone}
                        </a>
                    </div>

                    <div className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center text-center">
                        <div className="w-16 h-16 bg-gray-50 rounded-2xl flex items-center justify-center mb-6">
                            <Mail className="text-gray-800" size={32} />
                        </div>
                        <h3 className="text-2xl font-bold mb-4">Email Us</h3>
                        <p className="text-gray-500 mb-6 leading-relaxed">
                            Prefer writing? Send us an email and our team will get back to you within 2 hours.
                        </p>
                        <a href={`mailto:${SUPPORT_INFO.email}`} className="text-xl md:text-2xl font-bold text-[#FFB300] break-all hover:underline">
                            {SUPPORT_INFO.email}
                        </a>
                    </div>

                    <div className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center text-center">
                        <div className="w-16 h-16 bg-gray-50 rounded-2xl flex items-center justify-center mb-6">
                            <MapPin className="text-gray-800" size={32} />
                        </div>
                        <h3 className="text-2xl font-bold mb-4">Headquarters</h3>
                        <p className="text-gray-500 mb-6 leading-relaxed">
                            {SUPPORT_INFO.officeAddress}
                        </p>
                    </div>

                    <div className="bg-white p-10 rounded-3xl shadow-sm border border-gray-100 flex flex-col items-center text-center">
                        <div className="w-16 h-16 bg-yellow-50 rounded-2xl flex items-center justify-center mb-6">
                            <Clock className="text-[#FFB300]" size={32} />
                        </div>
                        <h3 className="text-2xl font-bold mb-4">Operating Hours</h3>
                        <p className="text-gray-500 mb-6 leading-relaxed">
                            Our platform operates 24 hours a day, 7 days a week. Support is always online.
                        </p>
                    </div>
                </div>

                {/* Contact Form */}
                <div className="mt-16 bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-12">
                    <div className="max-w-2xl mx-auto">
                        <div className="text-center mb-10">
                            <h2 className="text-3xl md:text-4xl font-black mb-3">
                                Send us a <span className="text-[#FFB300]">Message</span>
                            </h2>
                            <p className="text-gray-500 leading-relaxed">
                                Fill in the form and our team will get back to you shortly.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-5">
                            {/* Honeypot: hidden from real users, bots fill it */}
                            <input
                                type="text"
                                name="website"
                                value={form.website}
                                onChange={handleChange}
                                tabIndex={-1}
                                autoComplete="off"
                                className="hidden"
                                aria-hidden="true"
                            />

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                                        Full Name <span className="text-[#FFB300]">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        name="name"
                                        value={form.name}
                                        onChange={handleChange}
                                        placeholder="Your name"
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#FFB300] focus:ring-2 focus:ring-yellow-100 outline-none transition-all"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 mb-2">Phone</label>
                                    <input
                                        type="tel"
                                        name="phone"
                                        value={form.phone}
                                        onChange={handleChange}
                                        placeholder="+91 00000 00000"
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#FFB300] focus:ring-2 focus:ring-yellow-100 outline-none transition-all"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-gray-700 mb-2">Email</label>
                                <input
                                    type="email"
                                    name="email"
                                    value={form.email}
                                    onChange={handleChange}
                                    placeholder="you@example.com"
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#FFB300] focus:ring-2 focus:ring-yellow-100 outline-none transition-all"
                                />
                                <p className="text-xs text-gray-400 mt-1.5">Add an email or a phone number so we can reply.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-gray-700 mb-2">Subject</label>
                                <input
                                    type="text"
                                    name="subject"
                                    value={form.subject}
                                    onChange={handleChange}
                                    placeholder="What's this about?"
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#FFB300] focus:ring-2 focus:ring-yellow-100 outline-none transition-all"
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-gray-700 mb-2">
                                    Message <span className="text-[#FFB300]">*</span>
                                </label>
                                <textarea
                                    name="message"
                                    value={form.message}
                                    onChange={handleChange}
                                    rows={5}
                                    placeholder="Tell us how we can help..."
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#FFB300] focus:ring-2 focus:ring-yellow-100 outline-none transition-all resize-none"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={submitting}
                                className="w-full flex items-center justify-center gap-2 bg-[#1a1a1a] text-white font-bold py-4 rounded-xl hover:bg-[#FFB300] hover:text-[#1a1a1a] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                <Send size={18} />
                                {submitting ? 'Sending...' : 'Send Message'}
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ContactPage;
