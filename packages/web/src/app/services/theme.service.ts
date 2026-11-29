import { Injectable, effect, inject } from '@angular/core';
import { HttpClient } from "@angular/common/http";
import {BehaviorSubject, Subscription} from "rxjs";
import {DataService} from "./data.service";
import { ThemePreferenceService } from './theme-preference.service';

/**
 * Legacy RxJS facade over ThemePreferenceService, kept so pages that still
 * subscribe to `isDarkTheme` work until they are migrated (ADR 0002).
 * New code should inject ThemePreferenceService directly.
 */
@Injectable({
    providedIn: 'root'
})
export class ThemeService {
     isDarkTheme: BehaviorSubject<boolean>;
     subscriptions: Subscription;
    private _isDarkTheme: boolean;
    private _darkThemeColor: string;
    private _whiteThemeColor: string;
    private readonly preference = inject(ThemePreferenceService);

    constructor(private http: HttpClient,
                private dataService: DataService) {
        this.isDarkTheme = new BehaviorSubject(this.preference.scheme() === 'dark');
        this.subscriptions = new Subscription();
        this._darkThemeColor = 'papayawhip';
        this._whiteThemeColor = '#000000';
        effect(() => {
            this._isDarkTheme = this.preference.scheme() === 'dark';
            this.isDarkTheme.next(this._isDarkTheme);
        });
    }
    changeThemeColor(){
        this.preference.setPreference(this.preference.scheme() === 'dark' ? 'light' : 'dark');
        return true
    }

    setThemeColor(isDarkTheme){
        this.preference.setPreference(isDarkTheme ? 'dark' : 'light');
    }
    isDarkThemeCheck(){
        return this.preference.scheme() === 'dark';
    }

    public get mode(){
        return this._isDarkTheme
    }
    public get darkThemeColor(){
        return this._darkThemeColor
    }
    public get whiteThemeColor(){
        return this._whiteThemeColor
    }
    changeApexBarChartColors(chart: any, mode){
        const color = mode ? this.darkThemeColor : this.whiteThemeColor;
        //chartDailySpend
        chart.yaxis = {labels: {style: {colors: [color]}}};
        chart.xaxis.labels.style.colors = color;
        // for (let i = 0; i < chart.xaxis.categories.length; i++){
        //     chart.xaxis.labels.style.colors.push(color);
        // }
        chart.legend.labels = {
          colors: [color],
          useSeriesColors: false
        }
        chart.noData.style = {color: color};
//tooltips
        if (this.isDarkTheme){
            // chart.tooltip.fillSeriesColor = true;
            // chart.tooltip.theme = true;
        } else {
            //chartDailySpend
            // chart.tooltip = {y: {formatter: (val) => val+' $'}};
            // chart.tooltip.fillSeriesColor = false;
            // chart.tooltip.theme = false;
        }
        //assign
        chart = Object.assign({}, chart);
        return chart
    }
    // public set mode(value: boolean){
    //     this._isDarkTheme = value
    // }
}

